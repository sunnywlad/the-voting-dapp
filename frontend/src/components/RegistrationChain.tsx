'use client'

import { useEffect, useMemo, useRef, useState } from "react"
import type { Address } from "viem"
import { Card, CardContent } from "@/components/ui/card"
import RetryAlert from "@/components/RetryAlert"
import type { VoterEntry } from "@/hooks/useVoters"
import type { RegistrationRequest } from "@/hooks/useRegistrationRequests"
import { useReducedMotion } from "@/hooks/useReducedMotion"
import { shortAddress } from "@/lib/utils"
import { PALETTE } from "@/lib/palette"

// --- géométrie et cadences, verrouillées depuis design/chain-registration-prototype.html ---
// (réglages arrêtés le 14 juillet, après passage aux curseurs côté prototype ;
// ici ce ne sont plus des curseurs, mais des constantes figées : le port ne
// garde du prototype QUE ce qui a été validé, pas ses réglages en direct.)
const W = 1000
const H = 680
const PAD_X = 130
// La file des demandes occupe désormais le HAUT de la scène (elle occupait le
// bas dans le prototype) : les marges se retournent en conséquence, sinon les
// maillons lui rentreraient dedans.
const PAD_TOP = 165
const PAD_BOTTOM = 90
const QUEUE_Y = 60
const COLS = 4
// Deux colonnes servent encore l'anneau (plusieurs transactions peuvent être en
// vol ensemble) ; les maillons scellés, eux, ne portent qu'un électeur chacun.
const MAX_COLS = 2
const RAIL_W = 1.4
const PULSE_MS = 5000
const RARITY_MS = 2000
const WINDOW_SIZE = 14
const JITTER = 70
const DOT_R = 9
const CLUSTER_GAP = 20
const PIPE_W = 13
const LINK_GAP = 16
const MAX_COL_STEP = 330
const MAX_ROW_STEP = 190
const LERP_K = 0.09
const APPEAR = 0.2
const VANISH = 0.2
// Point de genèse (déploiement) : MÊME structure lumineuse qu'un électeur
// (dégradé radial + dotGlow), seule la couleur diffère — un gris. Trois stops
// calqués sur voterGrad (cœur clair → teinte → bord soutenu), à régler à l'œil.
const GENESIS_CORE = "#f1f4f7"
const GENESIS_FILL = "#c3ccd6"
const GENESIS_EDGE = "#93a1b0"

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const lerp = (a: number, b: number, k: number) => a + (b - a) * k

// décalage stable par emplacement : la dalle respire, mais ne frétille pas
function wobble(slot: number, axis: number): number {
  const s = Math.sin(slot * 12.9898 + axis * 78.233) * 43758.5453
  return (s - Math.floor(s) - 0.5) * 2
}

// Emplacement 0 = l'anneau (les transactions en vol), en tête. Les maillons
// scellés occupent 1, 2, 3… en serpentin : la chaîne remonte le temps en
// descendant l'écran.
//
// La grille est ADAPTATIVE : elle ne se dimensionne pas sur une capacité
// théorique de quatorze maillons, mais sur ceux qui existent réellement. Trois
// électeurs occupaient sinon une seule rangée sur quatre colonnes, soit un
// mince trait au milieu d'une vaste carte vide.
function slotPos(i: number, total: number): { x: number; y: number } {
  // Au plus la moitié des maillons par rangée : le serpentin se replie donc
  // toujours au moins une fois, et la chaîne occupe la HAUTEUR de la carte au
  // lieu de s'aplatir en un trait. Plafonné à COLS pour les longues chaînes.
  const cols = Math.max(2, Math.min(COLS, Math.ceil(total / 2)))
  const rows = Math.max(1, Math.ceil(total / cols))
  const row = Math.floor(i / cols)
  const k = i % cols
  const col = row % 2 === 0 ? k : cols - 1 - k
  // Le pas est PLAFONNÉ, la grille ne s'étire pas jusqu'aux bords : à deux
  // colonnes, un pas calculé sur toute la largeur atteignait 740 px et jetait
  // les maillons hors du cadre. La chaîne garde donc une échelle constante,
  // quel que soit le nombre de maillons, et c'est le recentrage (cf.
  // clusterTargets) qui la pose au milieu.
  const colW = Math.min((W - 2 * PAD_X) / (cols - 1), MAX_COL_STEP)
  const rowH = Math.min((H - PAD_TOP - PAD_BOTTOM) / Math.max(1, rows - 1), MAX_ROW_STEP)
  const jx = wobble(i, 0) * JITTER + wobble(i, 2) * JITTER * 0.45
  const jy = wobble(i, 1) * JITTER * 0.7 + wobble(i, 3) * JITTER * 0.3
  const M = 60
  return {
    x: clamp(PAD_X + col * colW + jx, M, W - M),
    y: clamp(PAD_TOP + row * rowH + jy, M, H - PAD_BOTTOM + 40),
  }
}

// la grappe est centrée sur l'ancre du bloc : les lignes se répartissent
// autour d'elle, elle ne pend pas depuis le haut
function clusterOffset(i: number, m: number): { dx: number; dy: number } {
  const col = i % MAX_COLS
  const row = Math.floor(i / MAX_COLS)
  const rows = Math.ceil(m / MAX_COLS)
  const cols = Math.min(m, MAX_COLS)
  return {
    dx: (col - (cols - 1) / 2) * CLUSTER_GAP * 1.5,
    dy: (row - (rows - 1) / 2) * CLUSTER_GAP,
  }
}

// rayon d'évitement : le lien s'arrête bien avant le nœud, il ne le touche pas
function clusterRadius(m: number): number {
  if (m === 0) return 20 + LINK_GAP
  const rows = Math.ceil(m / MAX_COLS)
  const cols = Math.min(m, MAX_COLS)
  const hx = ((cols - 1) / 2) * CLUSTER_GAP * 1.5 + DOT_R
  const hy = ((rows - 1) / 2) * CLUSTER_GAP + DOT_R
  return Math.hypot(hx, hy) + LINK_GAP
}

type ChainDot = {
  address: Address
  opacity: number
  strokeOnly: boolean
  message?: string
  deployment?: boolean
}

type ClusterNode = {
  key: string
  isRing: boolean
  count: number
  eyebrow: string
  dots: ChainDot[]
}

type RailRefs = {
  rail0?: SVGLineElement
  rail1?: SVGLineElement
  halo?: SVGCircleElement
  spark?: SVGCircleElement
  core?: SVGCircleElement
}

type PulseState = { p: number | null; next: number; phase: number }

type PopoverState =
  | { kind: "cluster"; eyebrow: string; dots: ChainDot[]; count: number; highlighted?: string; left: number; top: number }
  | { kind: "pending"; address: Address; message?: string; left: number; top: number }

type RegistrationChainProps = {
  entries: VoterEntry[]
  // Propriétaire du vote : signalé nommément dans les popovers, il s'inscrit
  // souvent lui-même et ne joint jamais de message (il n'a rien à demander).
  owner: Address | undefined
  // TOUTES les demandes, approuvées comprises : sert uniquement à
  // `messageByAddress`, pour afficher le message d'un électeur déjà scellé
  // dans les popovers (une demande approuvée reste dans les logs, cf.
  // Voting.tsx). La file en attente, elle, vient de `pendingRequests`
  // ci-dessous — deux props plutôt qu'un filtre refait ici, la plus simple
  // façon de servir les deux usages sans rien casser.
  requests: RegistrationRequest[]
  // Demandes déjà nettes des électeurs enregistrés (dérivées une seule fois
  // par Voting.tsx, cf. son `pendingRequests`) : ce composant n'a plus qu'à
  // retirer celles en vol (inFlightSet) pour obtenir sa file d'attente.
  pendingRequests: RegistrationRequest[]
  inFlight: Address[]
  isLoading: boolean
  isError: boolean
  refetch: () => void
  votingAddress: Address
  deploymentBlock: bigint
}

/**
 * Port React de design/chain-registration-prototype.html sur des données
 * réelles (events du contrat), phase 0 uniquement. Le prototype avait des
 * données factices et un timer qui scellait les blocs ; ici les blocs sont
 * de vrais groupements temporels (lib/registrationBuckets) et l'horloge du
 * prototype disparaît : les blocs scellés viennent du chain, seule la
 * frontière "quel créneau contient l'instant présent" est recalculée
 * localement (cf. l'intervalle de 10 s ci-dessous).
 *
 * Aucun setState dans la boucle rAF : la géométrie "structurelle" (quels
 * points, quels clusters) est recalculée par useMemo à chaque changement de
 * props/horloge et posée dans des refs (frameDataRef) ; la boucle rAF ne fait
 * que lire ces refs et MUTER des attributs SVG directement, jamais de
 * re-rendu React à 60 fps.
 */
const RegistrationChain = ({
  entries,
  owner,
  requests,
  pendingRequests,
  inFlight,
  isLoading,
  isError,
  refetch,
  votingAddress,
  deploymentBlock,
}: RegistrationChainProps) => {
  const stageWrapRef = useRef<HTMLDivElement | null>(null)
  const reducedMotion = useReducedMotion()
  const [popover, setPopover] = useState<PopoverState | null>(null)

  const inFlightSet = useMemo(() => new Set(inFlight.map((a) => a.toLowerCase())), [inFlight])
  const messageByAddress = useMemo(
    () => new Map(requests.map((r) => [r.requester.toLowerCase(), r.message])),
    [requests]
  )

  // File des demandes en attente : `pendingRequests` arrive déjà nette des
  // électeurs enregistrés (retranchement fait une fois par Voting.tsx), il ne
  // reste qu'à retirer celles en vol (une demande en vol vit dans l'anneau,
  // pas dans la file — c'est là que se joue le glissement visuel de la file
  // vers le bloc en formation).
  const pendingQueue = useMemo(
    () => pendingRequests.filter((r) => !inFlightSet.has(r.requester.toLowerCase())),
    [pendingRequests, inFlightSet]
  )

  // UN ÉLECTEUR = UN MAILLON, aucun regroupement. Un regroupement (par bloc ou
  // par tranche de temps) rendait la chaîne illisible dans le cas qui compte :
  // trois adresses inscrites coup sur coup se seraient fondues en un point
  // unique, et la chaîne n'aurait plus eu de chaîne que le nom. Les logs
  // arrivent chronologiques : on les retourne, le plus récent en tête, comme
  // dans le prototype où la chaîne se déroule vers le passé.
  const sealedShown = useMemo(() => [...entries].reverse().slice(0, WINDOW_SIZE), [entries])

  // L'anneau pointillé ne porte plus que les transactions EN VOL (addVoter
  // signé, reçu pas encore revenu) : le créneau de temps "ouvert" a disparu
  // avec le regroupement. Une adresse confirmée entre dans `entries` AVANT que
  // l'effet de purge de Voting.tsx ne la retire d'inFlight : sans ce filtre,
  // elle se dédoublerait le temps d'un rendu (même clé React, même entrée dans
  // la carte de refs DOM, un des deux points figé).
  const ringDots = useMemo<ChainDot[]>(() => {
    const settled = new Set(entries.map((e) => e.address.toLowerCase()))
    return inFlight
      .filter((address) => !settled.has(address.toLowerCase()))
      .map((address) => ({
        address,
        opacity: 1,
        strokeOnly: true,
        message: messageByAddress.get(address.toLowerCase()),
      }))
  }, [entries, inFlight, messageByAddress])

  const clusterNodes = useMemo<ClusterNode[]>(() => {
    const ringNode: ClusterNode = {
      key: "ring",
      isRing: true,
      count: ringDots.length,
      eyebrow: `En cours d'inscription : ${ringDots.length} transaction(s)`,
      dots: ringDots,
    }
    const sealedNodes: ClusterNode[] = sealedShown.map((e) => ({
      key: e.address.toLowerCase(),
      isRing: false,
      count: 1,
      eyebrow: `Électeur enregistré au bloc #${e.blockNumber.toString()}`,
      dots: [
        {
          address: e.address,
          opacity: 1,
          strokeOnly: false,
          message: messageByAddress.get(e.address.toLowerCase()),
        },
      ],
    }))
    // Le nœud de GENÈSE (déploiement du contrat) est TOUJOURS présent, en
    // queue de chaîne : il n'existe qu'un seul déploiement, jamais retiré par
    // la fenêtre glissante. Au-delà de WINDOW_SIZE électeurs, les plus anciens
    // sont masqués (sealedShown tronqué) : y accoler la genèse laisserait
    // croire à tort qu'elle suit le 14e électeur affiché, donc on ne l'ajoute
    // que si la fenêtre n'a RIEN tronqué.
    const deploymentNode: ClusterNode = {
      key: "deployment",
      isRing: false,
      count: 1,
      eyebrow: `Contrat déployé au bloc #${deploymentBlock.toString()}`,
      dots: [
        {
          address: votingAddress,
          opacity: 1,
          strokeOnly: false,
          deployment: true,
        },
      ],
    }
    if (entries.length <= WINDOW_SIZE) {
      return [ringNode, ...sealedNodes, deploymentNode]
    }
    return [ringNode, ...sealedNodes]
  }, [ringDots, sealedShown, messageByAddress, entries.length, deploymentBlock, votingAddress])

  // Le serpentin de slotPos remplit la scène en partant du coin haut-gauche :
  // avec deux ou trois maillons, la chaîne se tasse dans un angle. On la
  // RECENTRE donc horizontalement, en bloc — la verticale ne bouge pas, et la
  // file des demandes non plus (elle a ses propres cibles, absolues).
  // Le décalage est appliqué aux CIBLES, pas à un transform de groupe : le lerp
  // existant l'absorbe alors doucement au lieu de faire sauter la chaîne
  // entière à chaque nouvel électeur.
  const clusterTargets = useMemo(() => {
    const raw = clusterNodes.map((node, i) => ({ node, pos: slotPos(i, clusterNodes.length) }))
    const xs = raw.map((r) => r.pos.x)
    const dx = W / 2 - (Math.min(...xs) + Math.max(...xs)) / 2

    const map = new Map<string, { x: number; y: number; radius: number }>()
    raw.forEach(({ node, pos }) => {
      map.set(node.key, {
        x: pos.x + dx,
        y: pos.y,
        radius: clusterRadius(node.count),
      })
    })
    return map
  }, [clusterNodes])

  // Décalage STATIQUE de chaque électeur au sein de sa grappe (ne dépend que
  // de son index et de la taille de la grappe) : la position VIVANTE d'un
  // point clusterisé, elle, se recalcule chaque frame dans la boucle rAF à
  // partir de la position (lerpée) de sa grappe — deux étages de lerp, comme
  // le prototype (la grappe glisse vers son slot, le point glisse vers
  // grappe-vivante + décalage).
  const dotOffsets = useMemo(() => {
    const map = new Map<string, { clusterKey: string; dx: number; dy: number }>()
    clusterNodes.forEach((node) => {
      node.dots.forEach((d, i) => {
        const off = clusterOffset(i, node.dots.length)
        map.set(d.address.toLowerCase(), { clusterKey: node.key, dx: off.dx, dy: off.dy })
      })
    })
    return map
  }, [clusterNodes])

  const pendingTargets = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>()
    pendingQueue.forEach((r, i) => {
      map.set(r.requester.toLowerCase(), { x: 12 + i * 34, y: QUEUE_Y })
    })
    return map
  }, [pendingQueue])

  // Cible "de référence" utilisée UNIQUEMENT pour amorcer la position d'un
  // point qui vient d'apparaître (cf. posRef ci-dessous) : la boucle rAF,
  // elle, recalcule la cible vivante à chaque frame (grappe lerpée +
  // décalage), cette carte-ci ne sert qu'à ne jamais faire naître un point à
  // (0,0).
  const addressTargets = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>()
    pendingTargets.forEach((v, k) => map.set(k, v))
    dotOffsets.forEach((off, k) => {
      const c = clusterTargets.get(off.clusterKey)
      if (c) map.set(k, { x: c.x + off.dx, y: c.y + off.dy })
    })
    return map
  }, [pendingTargets, dotOffsets, clusterTargets])

  // --- refs de position, persistantes : identité par adresse (lowercased) ---
  const posRef = useRef<Map<string, { x: number; y: number }>>(new Map())
  const clusterPosRef = useRef<Map<string, { x: number; y: number }>>(new Map())

  // Synchronisation AVANT peinture : une clé nouvelle naît directement à sa
  // cible (pas de point fantôme à l'origine) ; en mode animation réduite,
  // TOUTE clé (nouvelle ou non) est reclampée sur sa cible, aucune animation
  // continue ne doit rester visible.
  addressTargets.forEach((target, key) => {
    if (!posRef.current.has(key) || reducedMotion) posRef.current.set(key, { ...target })
  })
  clusterTargets.forEach((target, key) => {
    if (!clusterPosRef.current.has(key) || reducedMotion) {
      clusterPosRef.current.set(key, { x: target.x, y: target.y })
    }
  })
  // petit ménage : une grappe sortie de la fenêtre visible (windowSize) ne
  // reviendra pas avec la même clé (les blocs ne se re-scellent pas), sa
  // position en mémoire ne sert plus à rien.
  for (const key of clusterPosRef.current.keys()) {
    if (!clusterTargets.has(key)) clusterPosRef.current.delete(key)
  }

  // --- refs DOM, capturées par les callback refs des éléments SVG ---
  const dotElRef = useRef<Map<string, SVGCircleElement>>(new Map())
  const ringCircleElRef = useRef<SVGCircleElement | null>(null)
  const railElRef = useRef<Map<string, RailRefs>>(new Map())
  const pulseStateRef = useRef<Map<string, PulseState>>(new Map())

  const registerDot = (address: string, el: SVGCircleElement | null) => {
    if (el) dotElRef.current.set(address, el)
    else dotElRef.current.delete(address)
  }
  function registerRail<K extends keyof RailRefs>(key: string, part: K, el: RailRefs[K] | null) {
    const current = railElRef.current.get(key) ?? {}
    current[part] = el ?? undefined
    railElRef.current.set(key, current)
  }

  // --- données "structurelles" pour la boucle rAF, rafraîchies chaque rendu ---
  const frameDataRef = useRef({
    clusterTargets,
    chain: clusterNodes,
    dotOffsets,
    pendingTargets,
  })
  frameDataRef.current = { clusterTargets, chain: clusterNodes, dotOffsets, pendingTargets }

  useEffect(() => {
    if (reducedMotion) return // aucune animation continue : les refs sont déjà clampées ci-dessus

    let raf = 0
    const updateEdge = (
      key: string,
      posA: { x: number; y: number },
      posB: { x: number; y: number },
      ra: number,
      rb: number,
      t: number
    ) => {
      const refs = railElRef.current.get(key)
      if (!refs?.rail0 || !refs.rail1 || !refs.halo || !refs.spark || !refs.core) return
      const off = () => {
        refs.rail0!.setAttribute("opacity", "0")
        refs.rail1!.setAttribute("opacity", "0")
        refs.halo!.setAttribute("opacity", "0")
        refs.spark!.setAttribute("opacity", "0")
        refs.core!.setAttribute("opacity", "0")
      }
      const dx = posB.x - posA.x
      const dy = posB.y - posA.y
      const len = Math.hypot(dx, dy) || 1
      const ux = dx / len
      const uy = dy / len
      const nx = -uy
      const ny = ux
      if (len - ra - rb < 8) {
        off()
        return
      }
      const x1 = posA.x + ux * ra
      const y1 = posA.y + uy * ra
      const x2 = posB.x - ux * rb
      const y2 = posB.y - uy * rb
      const h = PIPE_W / 2
      ;[refs.rail0, refs.rail1].forEach((l, s) => {
        const o = s === 0 ? h : -h
        l.setAttribute("x1", (x1 + nx * o).toFixed(1))
        l.setAttribute("y1", (y1 + ny * o).toFixed(1))
        l.setAttribute("x2", (x2 + nx * o).toFixed(1))
        l.setAttribute("y2", (y2 + ny * o).toFixed(1))
        l.setAttribute("stroke-width", String(RAIL_W))
        l.setAttribute("opacity", ".65")
      })

      let st = pulseStateRef.current.get(key)
      if (!st) {
        st = { p: null, next: t + Math.random() * RARITY_MS * 2, phase: 0 }
        pulseStateRef.current.set(key, st)
      }
      if (st.p === null) {
        if (t >= st.next) {
          st.p = 0
          st.phase = Math.random() * 6.28
        } else {
          refs.halo!.setAttribute("opacity", "0")
          refs.spark!.setAttribute("opacity", "0")
          refs.core!.setAttribute("opacity", "0")
          return
        }
      }
      st.p += 16.7 / PULSE_MS
      if (st.p > 1) {
        st.p = null
        st.next = t + RARITY_MS * (0.4 + Math.random() * 1.6)
        refs.halo!.setAttribute("opacity", "0")
        refs.spark!.setAttribute("opacity", "0")
        refs.core!.setAttribute("opacity", "0")
        return
      }
      const p = st.p
      let u: number
      let alpha: number
      if (p < APPEAR) {
        u = 0
        alpha = p / APPEAR
      } else if (p > 1 - VANISH) {
        u = 1
        alpha = (1 - p) / VANISH
      } else {
        const q = (p - APPEAR) / (1 - APPEAR - VANISH)
        u = q * q * (3 - 2 * q)
        alpha = 1
      }
      const shine = Math.pow((Math.sin(t * 0.0018 + st.phase) + 1) / 2, 2)
      const px = x1 + (x2 - x1) * u
      const py = y1 + (y2 - y1) * u
      refs.halo!.setAttribute("cx", px.toFixed(1))
      refs.halo!.setAttribute("cy", py.toFixed(1))
      refs.halo!.setAttribute("r", (h * 3.2).toFixed(2))
      refs.halo!.setAttribute("opacity", (alpha * (0.55 + 0.45 * shine)).toFixed(2))
      refs.spark!.setAttribute("cx", px.toFixed(1))
      refs.spark!.setAttribute("cy", py.toFixed(1))
      refs.spark!.setAttribute("r", (h * 0.72).toFixed(2))
      refs.spark!.setAttribute("opacity", alpha.toFixed(2))
      refs.core!.setAttribute("cx", px.toFixed(1))
      refs.core!.setAttribute("cy", py.toFixed(1))
      refs.core!.setAttribute("r", (h * 0.5).toFixed(2))
      refs.core!.setAttribute("opacity", (alpha * (0.1 + 0.9 * shine)).toFixed(2))
    }

    const frame = (t: number) => {
      const { clusterTargets: ct, chain, dotOffsets: dOff, pendingTargets: pT } =
        frameDataRef.current
      const k = LERP_K

      // 1) grappes : on lerp TOUTES les positions de grappe (même celles sans
      // rendu propre) puisque les points clusterisés en dépendent ensuite.
      ct.forEach((target, key) => {
        const pos = clusterPosRef.current.get(key)
        if (!pos) return
        pos.x = lerp(pos.x, target.x, k)
        pos.y = lerp(pos.y, target.y, k)
      })

      // 2) peinture de l'anneau pointillé
      if (ringCircleElRef.current) {
        const pos = clusterPosRef.current.get("ring")
        const ringNode = chain.find((n) => n.key === "ring")
        if (pos && ringNode) {
          ringCircleElRef.current.setAttribute("cx", pos.x.toFixed(1))
          ringCircleElRef.current.setAttribute("cy", pos.y.toFixed(1))
          ringCircleElRef.current.setAttribute("r", String(clusterRadius(ringNode.count) + 6))
        }
      }

      // 3) points : cible vivante = position (lerpée) de la grappe + décalage
      // statique, ou cible fixe de la file d'attente.
      dOff.forEach((off, address) => {
        const clusterPos = clusterPosRef.current.get(off.clusterKey)
        if (!clusterPos) return
        const pos = posRef.current.get(address)
        const el = dotElRef.current.get(address)
        if (!pos || !el) return
        const targetX = clusterPos.x + off.dx
        const targetY = clusterPos.y + off.dy
        pos.x = lerp(pos.x, targetX, k)
        pos.y = lerp(pos.y, targetY, k)
        el.setAttribute("cx", pos.x.toFixed(1))
        el.setAttribute("cy", pos.y.toFixed(1))
      })
      pT.forEach((target, address) => {
        const pos = posRef.current.get(address)
        const el = dotElRef.current.get(address)
        if (!pos || !el) return
        pos.x = lerp(pos.x, target.x, k)
        pos.y = lerp(pos.y, target.y, k)
        el.setAttribute("cx", pos.x.toFixed(1))
        el.setAttribute("cy", pos.y.toFixed(1))
      })

      // 4) rails + reflet : la chaîne réelle (le nœud de genèse en queue,
      // toujours présent, en fait partie comme n'importe quel autre maillon).
      for (let i = 0; i < chain.length - 1; i++) {
        const a = chain[i]
        const b = chain[i + 1]
        const posA = clusterPosRef.current.get(a.key)
        const posB = clusterPosRef.current.get(b.key)
        if (!posA || !posB) continue
        const ra = clusterRadius(a.count)
        const rb = clusterRadius(b.count)
        updateEdge(`${a.key}-${b.key}`, posA, posB, ra, rb, t)
      }

      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [reducedMotion])

  const openClusterPopover = (el: SVGGraphicsElement, node: ClusterNode, highlighted?: string) => {
    const wrap = stageWrapRef.current
    if (!wrap) return
    const wrapRect = wrap.getBoundingClientRect()
    const elRect = el.getBoundingClientRect()
    const x = elRect.left + elRect.width / 2 - wrapRect.left
    const y = elRect.top - wrapRect.top
    setPopover({
      kind: "cluster",
      eyebrow: node.eyebrow,
      dots: node.dots,
      count: node.count,
      highlighted,
      left: clamp(x + 16, 8, wrapRect.width - 312),
      top: clamp(y - 24, 8, wrapRect.height - 130),
    })
  }
  const openPendingPopover = (el: SVGGraphicsElement, address: Address, message?: string) => {
    const wrap = stageWrapRef.current
    if (!wrap) return
    const wrapRect = wrap.getBoundingClientRect()
    const elRect = el.getBoundingClientRect()
    const x = elRect.left + elRect.width / 2 - wrapRect.left
    const y = elRect.top - wrapRect.top
    setPopover({
      kind: "pending",
      address,
      message,
      left: clamp(x + 16, 8, wrapRect.width - 312),
      top: clamp(y - 24, 8, wrapRect.height - 130),
    })
  }

  const isOwnerAddress = (a: string) => Boolean(owner) && a.toLowerCase() === owner!.toLowerCase()

  const dotAriaLabel = (node: ClusterNode, d: ChainDot) =>
    d.deployment
      ? `Déploiement du contrat, bloc #${deploymentBlock.toString()}`
      : node.isRing
        ? `Bloc en formation, dont ${shortAddress(d.address)}`
        : `Bloc de ${node.count} électeur(s), dont ${shortAddress(d.address)}`

  return (
    <Card>
      <CardContent className="flex flex-col gap-2 px-0">
        {isError && (
          <div className="px-4">
            <RetryAlert
              message="Impossible de lire la chaîne d'inscription du contrat."
              onRetry={refetch}
            />
          </div>
        )}
        <div ref={stageWrapRef} className="relative">
          {isLoading && (
            <span className="absolute top-6 left-8 z-10 text-xs text-foreground">
              Actualisation…
            </span>
          )}
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label="Chaîne des blocs d'enregistrement des électeurs"
            style={{ width: "100%", aspectRatio: "5 / 3.4", display: "block" }}
            onClick={() => setPopover(null)}
          >
            <defs>
              <filter id="dotGlow" x="-160%" y="-160%" width="420%" height="420%">
                <feGaussianBlur stdDeviation="5" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <filter id="pulseGlow" x="-300%" y="-300%" width="700%" height="700%">
                <feGaussianBlur stdDeviation="6" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <radialGradient id="voterGrad">
                <stop offset="0%" stopColor={PALETTE.dotCore} />
                <stop offset="45%" stopColor={PALETTE.cyan} />
                <stop offset="100%" stopColor={PALETTE.electric} />
              </radialGradient>
              <radialGradient id="genesisGrad">
                <stop offset="0%" stopColor={GENESIS_CORE} />
                <stop offset="45%" stopColor={GENESIS_FILL} />
                <stop offset="100%" stopColor={GENESIS_EDGE} />
              </radialGradient>
              <radialGradient id="sparkGrad">
                <stop offset="0%" stopColor={PALETTE.white} />
                <stop offset="30%" stopColor={PALETTE.cyan} />
                <stop offset="70%" stopColor={PALETTE.turquoise} stopOpacity=".55" />
                <stop offset="100%" stopColor={PALETTE.turquoise} stopOpacity="0" />
              </radialGradient>
              <radialGradient id="haloGrad">
                <stop offset="0%" stopColor={PALETTE.cyan} stopOpacity=".55" />
                <stop offset="45%" stopColor={PALETTE.turquoise} stopOpacity=".3" />
                <stop offset="100%" stopColor={PALETTE.turquoise} stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* rails de la chaîne, de l'anneau vers le plus ancien */}
                {clusterNodes.slice(0, -1).map((node, i) => {
                  const next = clusterNodes[i + 1]
                  const key = `${node.key}-${next.key}`
                  return (
                    <g key={key}>
                      <line ref={(el) => registerRail(key, "rail0", el)} stroke={PALETTE.turquoise} strokeWidth={RAIL_W} strokeLinecap="butt" opacity={0.65} />
                      <line ref={(el) => registerRail(key, "rail1", el)} stroke={PALETTE.turquoise} strokeWidth={RAIL_W} strokeLinecap="butt" opacity={0.65} />
                      <circle ref={(el) => registerRail(key, "halo", el)} fill="url(#haloGrad)" opacity={0} />
                      <circle ref={(el) => registerRail(key, "spark", el)} fill="url(#sparkGrad)" filter="url(#pulseGlow)" opacity={0} />
                      <circle ref={(el) => registerRail(key, "core", el)} fill={PALETTE.white} opacity={0} />
                    </g>
                  )
                })}

                {/* anneau pointillé : les transactions en vol, masqué s'il n'y
                    en a aucune */}
                {ringDots.length > 0 && (() => {
                  const pos = posRefInitial(clusterPosRef, "ring")
                  return (
                    <circle
                      ref={(el) => {
                        ringCircleElRef.current = el
                      }}
                      fill="none"
                      stroke={PALETTE.inkMuted}
                      strokeWidth={1}
                      strokeDasharray="3 6"
                      opacity={0.45}
                      cx={pos.x}
                      cy={pos.y}
                      r={clusterRadius(ringDots.length) + 6}
                    />
                  )
                })()}

                {/* les points : un par électeur scellé, plus ceux de l'anneau */}
                {clusterNodes
                  .flatMap((node) =>
                    node.dots.map((d) => {
                      const pos = posRefInitial(posRef, d.address.toLowerCase())
                      return (
                        <circle
                          key={d.address}
                          ref={(el) => registerDot(d.address.toLowerCase(), el)}
                          cx={pos.x}
                          cy={pos.y}
                          r={DOT_R}
                          className="cursor-pointer"
                          fill={d.deployment ? "url(#genesisGrad)" : d.strokeOnly ? "none" : "url(#voterGrad)"}
                          stroke={!d.deployment && d.strokeOnly ? PALETTE.inkMuted : undefined}
                          strokeWidth={!d.deployment && d.strokeOnly ? 1.2 : undefined}
                          filter={d.strokeOnly ? undefined : "url(#dotGlow)"}
                          opacity={!d.deployment && d.strokeOnly ? 0.75 : d.opacity}
                          tabIndex={0}
                          role="button"
                          aria-label={dotAriaLabel(node, d)}
                          onClick={(e) => {
                            e.stopPropagation()
                            openClusterPopover(e.currentTarget, node, d.address.toLowerCase())
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault()
                              openClusterPopover(e.currentTarget, node, d.address.toLowerCase())
                            }
                          }}
                        />
                      )
                    })
                  )}

                {/* file des demandes en attente */}
                {pendingQueue.map((r, i) => {
                  const pos = posRefInitial(posRef, r.requester.toLowerCase())
                  return (
                    <circle
                      key={r.requester}
                      ref={(el) => registerDot(r.requester.toLowerCase(), el)}
                      cx={pos.x}
                      cy={pos.y}
                      r={DOT_R}
                      className="cursor-pointer"
                      fill="none"
                      stroke={PALETTE.inkMuted}
                      strokeWidth={1.2}
                      opacity={0.75}
                      tabIndex={0}
                      role="button"
                      aria-label={`Demande de ${shortAddress(r.requester)}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        openPendingPopover(e.currentTarget, r.requester, r.message || undefined)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault()
                          openPendingPopover(e.currentTarget, r.requester, r.message || undefined)
                        }
                      }}
                    />
                  )
                })}
                <text
                  x={0}
                  y={QUEUE_Y - 26}
                  fontSize={10}
                  letterSpacing={1.4}
                  fill={PALETTE.inkMuted}
                  fontFamily="ui-monospace, Menlo, monospace"
                >
                  {pendingQueue.length
                    ? `DEMANDES EN ATTENTE (${pendingQueue.length})`
                    : "AUCUNE DEMANDE EN ATTENTE"}
                </text>
          </svg>

          {popover && (
            <div
              className="pointer-events-none absolute z-20 max-w-[300px] rounded-[10px] border bg-popover p-3 text-sm text-popover-foreground shadow-lg"
              style={{ left: popover.left, top: popover.top, borderColor: PALETTE.azur }}
            >
              {popover.kind === "cluster" ? (
                <>
                  <div className="text-[0.64rem] tracking-[0.1em] text-foreground uppercase">
                    {popover.eyebrow}
                  </div>
                  <ul className="mt-1.5 list-disc pl-4 font-mono text-[0.72rem] leading-relaxed text-foreground">
                    {popover.dots.slice(0, 10).map((d) => (
                      <li
                        key={d.address}
                        style={{
                          color:
                            d.address.toLowerCase() === popover.highlighted
                              ? PALETTE.azurDeep
                              : undefined,
                        }}
                      >
                        {shortAddress(d.address)}
                        {isOwnerAddress(d.address) && (
                          <span className="ml-1.5 not-italic" style={{ color: PALETTE.azurDeep }}>
                            propriétaire
                          </span>
                        )}
                        {d.message && (
                          <span className="opacity-75">
                            {" "}
                            « {d.message.slice(0, 34)}
                            {d.message.length > 34 ? "…" : ""} »
                          </span>
                        )}
                      </li>
                    ))}
                    {popover.count > 10 && <li>et {popover.count - 10} autre(s)…</li>}
                  </ul>
                </>
              ) : (
                <>
                  <div className="text-[0.64rem] tracking-[0.1em] text-foreground uppercase">
                    Demande en attente
                  </div>
                  <div className="mt-1.5 font-mono text-[0.78rem] break-all" style={{ color: PALETTE.azurDeep }}>
                    {popover.address}
                    {isOwnerAddress(popover.address) && (
                      <span className="ml-1.5 font-sans">propriétaire</span>
                    )}
                  </div>
                  {popover.message ? (
                    <div className="italic">« {popover.message} »</div>
                  ) : (
                    <div className="text-foreground">Aucun message joint.</div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

// Lecture de la position courante (déjà synchronisée plus haut dans le corps
// du composant) pour l'attribut initial cx/cy — évite qu'un point apparaisse
// une frame à (0,0) avant le premier passage de la boucle rAF.
function posRefInitial(ref: React.RefObject<Map<string, { x: number; y: number }>>, key: string) {
  return ref.current.get(key) ?? { x: W / 2, y: H / 2 }
}

export default RegistrationChain
