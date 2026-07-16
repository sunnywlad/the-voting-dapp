'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useReadContract } from "wagmi"
import type { Address } from "viem"
import { Card, CardContent } from "@/components/ui/card"
import RetryAlert from "@/components/RetryAlert"
import { Chevron } from "@/components/VoterList"
import type { Proposal } from "@/hooks/useProposals"
import { contractAbi } from "@/constants"
import { PALETTE } from "@/lib/palette"

// --- géométrie et cadences, verrouillées depuis design/plasma-globe-prototype.html ---
// (le prototype avait des curseurs — Propositions, Période, Flottement,
// Rapidité — pour arrêter les réglages en direct ; ici ce sont des constantes
// figées : le port ne garde du prototype QUE ce qui a été validé, jamais ses
// réglages en direct.)
const W = 1000
const H = 680
const CX = 500
// Cœur remonté (était à mi-hauteur, 340) : la scène se lisait basse. La couronne
// reste sous le sommet du viewBox aux petits effectifs (dans les faits, le
// correcteur teste avec peu d'adresses) ; seuls les cas extrêmes (~50 nœuds)
// friseraient le bord haut, avec des points minuscules, sans gravité.
const CY = 190
const MAX_SHOWN = 50
const SEGMENTS = 16 // brisures par filament
const TICK = 140 // ms entre deux sauts du tracé (hérité du prototype ; le profil « voyageur » l'a rendu inutile, gardé pour mémoire)
// Mouvement, transcrit tel quel de drawFrame : ne rien « améliorer » ici.
const PERIOD_MS = 12500 // le zigzag gelé glisse le long du filament sur cette période
const FLOAT_AMP = 8.5 // amplitude de la dérive x/y du nœud autour de son ancre
const FLOAT_SPEED = 0.6 // rapidité de cette dérive
const SHOWN_LERP = 0.08 // vitesse d'inflation du rayon vers sa cible
// Filaments orphelins (sans nœud) qui garnissent le globe tant qu'il y a moins
// de dix propositions. Le vivier est PLUS LARGE que l'affichage pour casser la
// répétition : ORPHAN_POOL - n tendrils existent, mais seuls ~(ORPHAN_VISIBLE -
// n) sont allumés à un instant donné (duty cycle), et chacun renaît AILLEURS à
// chaque cycle. Sans cela, les mêmes dix positions revenaient en boucle.
const ORPHAN_VISIBLE = 10
const ORPHAN_POOL = 30

void TICK // constante conservée pour mémoire (cf. ci-dessus), volontairement inutilisée

// bruit déterministe par (id, segment, tick) — copié à l'identique du prototype.
// Sert au profil de zigzag GELÉ : la même paire (id, cran) rend toujours la
// même cassure, si bien que le tracé ne saute jamais d'une frame à l'autre.
function noise(a: number, b: number, c: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
  return s - Math.floor(s) - 0.5
}

// --- modes dérivés du statut du contrat ---
// submit  : soumission (status 1) ou inscription passée (status 2) — nœuds égaux.
// vote    : session de vote, premier tour (status 3, currentRound === 1).
// tiebreak: tour de départage (status 3, currentRound >= 2) — seuls les éligibles.
// ended   : session close (status 4) — mouvement vivant, leaders à égalité cerclés.
// tallied : dépouillé (status 5) — mouvement FIGÉ, gagnant mis en avant.
type Mode = "submit" | "vote" | "tiebreak" | "ended" | "tallied"

function modeFromStatus(status: number | undefined, currentRound: number | undefined): Mode {
  if (status === 3) return currentRound !== undefined && currentRound >= 2 ? "tiebreak" : "vote"
  if (status === 4) return "ended"
  if (status === 5) return "tallied"
  // status 1, 2, ou encore inconnu (undefined, le temps d'une lecture) : la
  // scène ouvre en phase 1, donc soumission par défaut.
  return "submit"
}

// γ GLISSE avec l'échelle des voix : 0,55 quand le maximum est petit (≤ 4),
// 1,3 quand il est grand (≥ 60), interpolé linéairement sur log(max) entre les
// deux. Raison : le ratio brut ignore l'échelle. À 5 voix distribuées, une
// proposition qui en tient 2 PÈSE encore (γ bas ⇒ courbe plate ⇒ r ≈ 17 px face
// aux 26 px du leader) ; à 800 voix, ces mêmes 2 voix ne sont que poussière
// (r ≈ 6 px). Le prototype figeait γ = 1,3 et donnait un éclat de 3,5 px à toute
// proposition sans voix — ce n'est plus un nœud, d'où le plancher à 6 px.
function gammaFor(max: number): number {
  if (max <= 4) return 0.55
  if (max >= 60) return 1.3
  const t = (Math.log(max) - Math.log(4)) / (Math.log(60) - Math.log(4))
  return 0.55 + t * (1.3 - 0.55)
}

type GlobeNode = {
  id: number
  description: string
  proposer: Address
  // Bloc d'ajout de la proposition, transporté depuis Proposal.blockNumber
  // uniquement pour reconstituer un objet Proposal complet dans le popover
  // (cf. openPopover) : le globe lui-même n'en fait rien visuellement.
  blockNumber: bigint
  votes: number
  // ancre (fixe pour un rendu donné) : le nœud FLOTTE autour, il ne s'y pose pas.
  angle: number
  dist: number
  x: number
  y: number
  // rayon CIBLE : le rayon affiché (shownRef) glisse vers lui à chaque frame.
  targetRadius: number
  fillWinner: boolean
  dim: boolean
  filamentStroke: string
  // halo : un cercle tracé autour du nœud (couleur/épaisseur figées par rendu,
  // seuls cx/cy/r suivent le nœud à chaque frame).
  haloStroke: string
  haloWidth: number
  isOwner: boolean
  isAccount: boolean
}

type OrphanFilament = {
  seed: number
  life: number // durée d'un cycle apparition→disparition (ms)
  offset: number // décalage de phase, pour que les tendrils respirent en décalé
  // angle/dist ne sont PAS figés ici : ils sont retirés au bruit à chaque cycle
  // dans la boucle rAF (cf. drawFrame), pour que le tendril renaisse ailleurs.
}

type PopoverState = {
  proposal: Proposal
  isOwner: boolean
  isAccount: boolean
  left: number
  top: number
}

type PlasmaGlobeProps = {
  proposals: Proposal[]
  status: number | undefined
  currentRound: number | undefined
  awaitingOwnerTieBreak: boolean
  eligibleProposalIds: Set<number> | undefined
  tiedLeaderIds: Set<number>
  owner: Address | undefined
  account: Address | undefined
  votingAddress: Address
  isError: boolean
  refetch: () => void
  onFocusProposal: (id: number) => void
  // Mode DÉCORATIF, isolé : le globe devient un fond de page plein cadre, sans
  // Card, sans rognage, sans popover, sans poll. Toute la géométrie et
  // l'animation restent identiques ; seul l'habillage change. Absent/false sur
  // le chemin de vote (Voting.tsx), qui reste rigoureusement inchangé.
  decorative?: boolean
}

/**
 * Port React de design/plasma-globe-prototype.html sur les données réelles des
 * hooks (useProposals), phase 1 uniquement montée pour l'instant, mais la
 * scène connaît déjà toutes les phases. Composant PRÉSENTATIONNEL : il ne fait
 * aucun getLogs, tout arrive en props depuis Voting.tsx.
 *
 * Le contrat = le cœur incandescent au centre ; chaque PROPOSITION = un nœud en
 * orbite, relié au cœur par un filament brisé et vivant ; le rayon du nœud
 * porte son nombre de voix. Comme RegistrationChain : refs + boucle rAF qui
 * MUTE directement les attributs SVG, JAMAIS de setState dans la boucle ; la
 * géométrie structurelle (quels nœuds, où, de quelle couleur) est un useMemo
 * relu par la boucle via frameDataRef ; le popover est un div React posé en
 * absolu au-dessus du SVG.
 */
const PlasmaGlobe = ({
  proposals,
  status,
  currentRound,
  awaitingOwnerTieBreak,
  eligibleProposalIds,
  tiedLeaderIds,
  owner,
  account,
  votingAddress,
  isError,
  refetch,
  onFocusProposal,
  decorative = false,
}: PlasmaGlobeProps) => {
  const stageWrapRef = useRef<HTMLDivElement | null>(null)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [popover, setPopover] = useState<PopoverState | null>(null)

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    setReducedMotion(mq.matches)
    const onChange = () => setReducedMotion(mq.matches)
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [])

  const mode = modeFromStatus(status, currentRound)

  // LE GAGNANT SE LIT, IL NE SE CALCULE JAMAIS. Le prototype prenait le max des
  // voix ; c'est FAUX ici : après resolveTie, l'owner CHOISIT parmi les leaders
  // à égalité, et son choix n'est pas forcément le max. winningProposalID est
  // un getter public nu (aucun `account`). Winner.tsx fait déjà cette lecture :
  // react-query dédoublonne la clé, donc zéro RPC supplémentaire.
  const winningIdQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "winningProposalID",
    query: { enabled: status === 5 },
  })
  const winnerId = winningIdQuery.data !== undefined ? Number(winningIdQuery.data) : undefined

  const ownerLc = owner?.toLowerCase()
  const accountLc = account?.toLowerCase()

  // --- pool affiché + géométrie structurelle (recalculé quand les props changent) ---
  const nodes = useMemo<GlobeNode[]>(() => {
    // 1) sélection du pool selon le mode
    let pool = proposals
    if (mode === "tiebreak") {
      // départage : seuls les éligibles restent en scène (les autres quittent).
      pool = proposals.filter((p) => eligibleProposalIds?.has(p.id) ?? true)
    }
    // 2) règle des 50 : soumission → les 50 premières ; sinon → les 50 plus
    // votées (le départage a déjà filtré sur l'éligibilité).
    if (pool.length > MAX_SHOWN) {
      pool =
        mode === "submit"
          ? pool.slice(0, MAX_SHOWN)
          : [...pool]
              .sort((a, b) => b.currentRoundVoteCount - a.currentRoundVoteCount || a.id - b.id)
              .slice(0, MAX_SHOWN)
    }

    const n = pool.length
    const ring = Math.min(255, 195 + 4 * n)
    // échelle des rayons : max des voix du pool (jamais < 1), γ glissant.
    const votes = pool.map((p) => p.currentRoundVoteCount)
    const max = Math.max(1, ...votes)
    const gamma = gammaFor(max)
    const withVotes = mode !== "submit"

    return pool.map((p, i) => {
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2 + (i % 2) * 0.07
      const dist = ring * (0.82 + ((i * 37) % 23) / 60)
      const x = CX + Math.cos(angle) * dist
      const rawY = CY + Math.sin(angle) * dist * 0.88

      // rayon : 9 px fixes tant qu'aucune voix n'est comptée (status 1/2),
      // sinon plancher 6 px + amplitude 20 px selon le ratio de voix élevé à γ.
      const baseR = withVotes ? 6 + 20 * Math.pow(p.currentRoundVoteCount / max, gamma) : 9
      const isWinner = mode === "tallied" && winnerId !== undefined && p.id === winnerId
      const targetRadius = baseR * (isWinner ? 1.35 : 1)
      // L'ancre reste sous le sommet du viewBox quel que soit l'effectif : à
      // n=1 (vue restreinte du gagnant), angle -π/2 + gagnant ×1,35 + halo
      // (+6, trait ≤2) + flottement ±FLOAT_AMP franchissaient y=0 et le svg
      // tronquait le nœud. Clamp à froid, les constantes de mouvement sont
      // intouchées.
      const y = Math.max(rawY, targetRadius + 7 + FLOAT_AMP + 2)
      const dim = mode === "tallied" && !isWinner
      // leaders à égalité cerclés : quand l'owner doit encore trancher (status
      // 4 + awaitingOwnerTieBreak), sa décision porte sur exactement ceux-là.
      const ringedTied = mode === "ended" && awaitingOwnerTieBreak && tiedLeaderIds.has(p.id)

      const pl = p.proposer.toLowerCase()
      // Owner et compte connecté peuvent être la même adresse : le halo owner
      // (azur) l'emporte alors. Le turquoise a été demandé puis refusé : le nœud
      // EST déjà rempli du dégradé turquoise, un halo turquoise autour d'un nœud
      // turquoise ne dit rien. L'azur est la couleur du cœur et des filaments,
      // celle du CONTRAT — l'owner en devient une émanation. Comparaison en
      // minuscules des deux côtés (viem checksume l'ABI, pas log.address).
      const isOwner = Boolean(ownerLc) && pl === ownerLc
      const isAccount = Boolean(accountLc) && pl === accountLc

      // priorité des cercles : gagnant, puis leader à départager, puis owner,
      // puis compte connecté, sinon aucun.
      let haloStroke = "none"
      let haloWidth = 0
      if (isWinner) {
        haloStroke = PALETTE.goldHalo
        haloWidth = 1.5
      } else if (ringedTied) {
        haloStroke = PALETTE.azurDeep
        haloWidth = 2
      } else if (isOwner) {
        haloStroke = PALETTE.azur
        haloWidth = 1.5
      } else if (isAccount) {
        haloStroke = PALETTE.cyan
        haloWidth = 1.5
      }

      return {
        id: p.id,
        description: p.description,
        proposer: p.proposer,
        blockNumber: p.blockNumber,
        votes: p.currentRoundVoteCount,
        angle,
        dist,
        x,
        y,
        targetRadius,
        fillWinner: isWinner,
        dim,
        filamentStroke: PALETTE.azur,
        haloStroke,
        haloWidth,
        isOwner,
        isAccount,
      }
    })
  }, [
    proposals,
    mode,
    eligibleProposalIds,
    awaitingOwnerTieBreak,
    tiedLeaderIds,
    winnerId,
    ownerLc,
    accountLc,
  ])

  // Un vrai globe plasma au repos ne s'éteint pas : ses tendrils tâtonnent vers
  // le verre. On COMPLÈTE toujours la scène à ORPHAN_COUNT filaments : autant de
  // filaments ORPHELINS (sans nœud au bout) qu'il manque de propositions pour
  // atteindre dix. À zéro proposition, dix orphelins (l'état vide) ; à trois, il
  // en reste sept ; à dix ou plus, aucun. Ils suivent la MÊME physique (Bézier +
  // zigzag voyageur) et respirent chacun sur leur durée de vie décalée. Générés
  // une fois (positions déterministes via noise) : leur identité ne change pas,
  // seule leur opacité respire, et on n'en montre que les premiers.
  const orphans = useMemo<OrphanFilament[]>(() => {
    return Array.from({ length: ORPHAN_POOL }, (_, i) => {
      const seed = 1000 + i
      return {
        seed,
        // vies LONGUES : l'apparition et la disparition sont lentes, le globe
        // respire sans s'agiter (un premier réglage court frétillait trop).
        life: 6000 + (noise(seed, 3, 0) + 0.5) * 5000,
        offset: (noise(seed, 4, 0) + 0.5) * 12000,
      }
    })
  }, [])

  // Vivier réellement peuplé : (ORPHAN_POOL - n) tendrils existent (chemins DOM),
  // tous éteints dès qu'il y a dix propositions. Le duty cycle en allume en
  // moyenne (ORPHAN_VISIBLE - n) à la fois : duty = visibles / vivier ≈ 1/3.
  const orphanPoolSize = nodes.length >= ORPHAN_VISIBLE ? 0 : ORPHAN_POOL - nodes.length
  const orphanDuty = orphanPoolSize > 0 ? (ORPHAN_VISIBLE - nodes.length) / orphanPoolSize : 0
  // Rayon de la couronne des nœuds (même formule que la géométrie ci-dessus) :
  // les orphelins visent le MÊME anneau que les vraies propositions, pour que
  // tous les filaments atteignent une même coquille plutôt que des longueurs
  // disparates.
  const ringRadius = Math.min(255, 195 + 4 * nodes.length)
  const frozen = reducedMotion

  // --- refs de rayon affiché, persistantes : identité par id de proposition ---
  // Un nœud NOUVELLEMENT apparu naît à shown = 0 pour s'inflater en place au
  // lieu de surgir (comme p.shown dans le prototype).
  const shownRef = useRef<Map<number, number>>(new Map())
  {
    const alive = new Set(nodes.map((n) => n.id))
    nodes.forEach((n) => {
      if (!shownRef.current.has(n.id)) shownRef.current.set(n.id, 0)
    })
    for (const id of shownRef.current.keys()) {
      if (!alive.has(id)) shownRef.current.delete(id)
    }
  }

  // --- refs DOM, capturées par les callback refs des éléments SVG ---
  const filamentElRef = useRef<Map<number, SVGPathElement>>(new Map())
  const nodeElRef = useRef<Map<number, SVGCircleElement>>(new Map())
  const haloElRef = useRef<Map<number, SVGCircleElement>>(new Map())
  const orphanElRef = useRef<Map<number, SVGPathElement>>(new Map())

  const registerFilament = (id: number, el: SVGPathElement | null) => {
    if (el) filamentElRef.current.set(id, el)
    else filamentElRef.current.delete(id)
  }
  const registerNode = (id: number, el: SVGCircleElement | null) => {
    if (el) nodeElRef.current.set(id, el)
    else nodeElRef.current.delete(id)
  }
  const registerHalo = (id: number, el: SVGCircleElement | null) => {
    if (el) haloElRef.current.set(id, el)
    else haloElRef.current.delete(id)
  }
  const registerOrphan = (seed: number, el: SVGPathElement | null) => {
    if (el) orphanElRef.current.set(seed, el)
    else orphanElRef.current.delete(seed)
  }

  // Ralentissement SUPPLÉMENTAIRE du cycle apparition/disparition des orphelins
  // en dépouillement : la boucle passe déjà t·0,5 (globe à mi-vitesse), ce
  // facteur s'y COMPOSE pour le seul rythme d'allumage des orphelins (0,5 de
  // plus ⇒ ×0,25 du temps réel), l'écran de résultat respirant plus lentement
  // que les nœuds. N'affecte ni l'ondulation du filament ni le flottement, qui
  // gardent la demi-vitesse commune.
  const orphanTimeScale = mode === "tallied" ? 0.5 : 1

  // --- données structurelles pour la boucle rAF, rafraîchies chaque rendu ---
  const frameDataRef = useRef({ nodes, orphans, orphanPoolSize, orphanDuty, ringRadius, orphanTimeScale })
  frameDataRef.current = { nodes, orphans, orphanPoolSize, orphanDuty, ringRadius, orphanTimeScale }

  // Le tracé d'un filament (spine de Bézier quadratique + zigzag gelé mais
  // voyageur), transcrit verbatim de drawFrame : cœur → point (ex, ey).
  const filamentPath = useCallback(
    (id: number, ex: number, ey: number, angle: number, dist: number, t: number, still: boolean) => {
      const wob = still
        ? 0
        : Math.sin(t * 0.001 * (0.6 + (id % 7) * 0.13) + id * 1.7) * (14 + dist * 0.06)
      const mx = (CX + ex) / 2 - Math.sin(angle) * wob
      const my = (CY + ey) / 2 + Math.cos(angle) * wob
      const dx = ex - CX
      const dy = ey - CY
      const len = Math.hypot(dx, dy) || 1
      const nx = -dy / len
      const ny = dx / len
      let d = `M ${CX} ${CY}`
      for (let s = 1; s < SEGMENTS; s++) {
        const f = s / SEGMENTS
        const g = 1 - f
        const bx = g * g * CX + 2 * g * f * mx + f * f * ex
        const by = g * g * CY + 2 * g * f * my + f * f * ey
        const amp = 9 * Math.sin(Math.PI * f) // ancré aux deux bouts
        // profil GELÉ mais VOYAGEUR : il glisse le long du filament (période =
        // sa longueur), interpolé entre les crans pour rester continu.
        const u = (((f - (still ? 0 : t / PERIOD_MS)) % 1) + 1) % 1
        const xLat = u * SEGMENTS
        const j = Math.floor(xLat)
        const frac = xLat - j
        const j0 = j % SEGMENTS
        const j1 = (j + 1) % SEGMENTS
        const va = noise(id, j0, 0) * (0.6 + Math.abs(noise(id, j0 + 50, 0)) * 1.1)
        const vb = noise(id, j1, 0) * (0.6 + Math.abs(noise(id, j1 + 50, 0)) * 1.1)
        const off = (va + (vb - va) * frac) * 2 * amp
        d += ` L ${(bx + nx * off).toFixed(1)} ${(by + ny * off).toFixed(1)}`
      }
      d += ` L ${ex.toFixed(1)} ${ey.toFixed(1)}`
      return d
    },
    []
  )

  // Peinture d'une frame : lit les refs (structure + DOM), MUTE les attributs,
  // jamais de setState. `still` gèle flottement et zigzag ; `snap` colle le
  // rayon affiché à sa cible (au repos, inutile de l'animer).
  const drawFrame = useCallback(
    (t: number, still: boolean, snap: boolean) => {
      const { nodes: ns, orphans: orph, orphanPoolSize: poolSize, orphanDuty: duty, ringRadius: ring, orphanTimeScale: oScale } =
        frameDataRef.current

      // filaments orphelins : `poolSize` tendrils dans le vivier, mais seuls
      // ~(poolSize · duty) allumés à un instant donné (duty ≈ 1/3). Chacun
      // RENAÎT AILLEURS à chaque cycle — angle et distance retirés au bruit
      // indexé sur le numéro de cycle — de sorte que le même chemin DOM ne
      // retrace jamais deux fois le même tendril : c'est ce qui casse la
      // répétition. Le saut de position au changement de cycle est invisible,
      // l'opacité y valant zéro (hors de la fenêtre `duty`).
      for (let k = 0; k < poolSize; k++) {
        const o = orph[k]
        if (!o) continue
        const el = orphanElRef.current.get(o.seed)
        if (!el) continue
        const tt = t * oScale + o.offset
        const cycle = Math.floor(tt / o.life)
        const phase = ((tt % o.life) + o.life) % o.life / o.life
        const angle = (noise(o.seed, cycle, 1) + 0.5) * Math.PI * 2
        // même coquille que les nœuds réels (0,88..1,12 de l'anneau) : les
        // orphelins ne sont plus ni plus courts ni plus longs que les vraies
        // propositions, seule leur direction varie.
        const dist = ring * (0.88 + (noise(o.seed, cycle, 2) + 0.5) * 0.24)
        const ex =
          CX +
          Math.cos(angle) * dist +
          (still ? 0 : Math.sin(t * 0.001 * FLOAT_SPEED * (0.8 + (o.seed % 5) * 0.11) + o.seed * 2.1) * FLOAT_AMP)
        const ey =
          CY +
          Math.sin(angle) * dist * 0.88 +
          (still ? 0 : Math.cos(t * 0.001 * FLOAT_SPEED * (0.95 + (o.seed % 7) * 0.07) + o.seed * 1.3) * FLOAT_AMP)
        el.setAttribute("d", filamentPath(o.seed, ex, ey, angle, dist, t, still))
        // opacité : allumé seulement dans la fenêtre `duty` du cycle, éteint le
        // reste du temps (≈ 2/3) — d'où le fort taux de disparition voulu.
        const opacity = duty > 0 && phase < duty ? Math.sin((phase / duty) * Math.PI) * 0.55 : 0
        el.setAttribute("opacity", opacity.toFixed(2))
      }

      ns.forEach((p) => {
        // rayon affiché : glisse vers la cible (ou collé si snap).
        let shown = shownRef.current.get(p.id) ?? p.targetRadius
        shown = snap ? p.targetRadius : shown + (p.targetRadius - shown) * SHOWN_LERP
        shownRef.current.set(p.id, shown)

        // flottement du nœud : dérive sinusoïdale x/y autour de l'ancre,
        // fréquences légèrement désaccordées pour un mouvement non circulaire.
        const ex =
          p.x +
          (still ? 0 : Math.sin(t * 0.001 * FLOAT_SPEED * (0.8 + (p.id % 5) * 0.11) + p.id * 2.1) * FLOAT_AMP)
        const ey =
          p.y +
          (still ? 0 : Math.cos(t * 0.001 * FLOAT_SPEED * (0.95 + (p.id % 7) * 0.07) + p.id * 1.3) * FLOAT_AMP)

        const fil = filamentElRef.current.get(p.id)
        if (fil) fil.setAttribute("d", filamentPath(p.id, ex, ey, p.angle, p.dist, t, still))

        const node = nodeElRef.current.get(p.id)
        if (node) {
          node.setAttribute("cx", ex.toFixed(1))
          node.setAttribute("cy", ey.toFixed(1))
          node.setAttribute("r", shown.toFixed(1))
        }
        const halo = haloElRef.current.get(p.id)
        if (halo) {
          halo.setAttribute("cx", ex.toFixed(1))
          halo.setAttribute("cy", ey.toFixed(1))
          halo.setAttribute("r", (shown + 6).toFixed(1))
        }
      })
    },
    [filamentPath]
  )

  // Boucle rAF : active tant que la scène n'est pas figée (animation réduite).
  // `still` reste faux ici — le gel passe par l'effet static. En dépouillement
  // (mode "tallied"), le globe continue de tourner mais à moitié vitesse : le
  // facteur est lu depuis une ref pour ne pas redéclencher l'effet à chaque
  // changement de mode.
  const speedRef = useRef(1)
  speedRef.current = mode === "tallied" ? 0.5 : 1
  useEffect(() => {
    if (frozen) return
    let raf = 0
    const loop = (t: number) => {
      drawFrame(t * speedRef.current, false, false)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [frozen, drawFrame])

  // Peinture STATIQUE : quand la scène est figée (animation réduite ou status
  // 5), une seule frame, rayons collés à leur cible, aucune boucle. Redessine
  // aussi si la structure change en étant figée (ex. dépouillé recomposé).
  useEffect(() => {
    if (!frozen) return
    drawFrame(0, true, true)
  }, [frozen, drawFrame, nodes, orphans, orphanPoolSize, orphanDuty, ringRadius])

  // Le poll de 10 s : la scène doit respirer avec les dépôts des AUTRES
  // électeurs, la phase 1 n'a plus de tableau de bord pour rafraîchir. PIÈGE :
  // `refetch` de useProposals est une nouvelle flèche à chaque rendu ; un effet
  // qui en dépendrait démonterait et remonterait l'intervalle sans fin. On le
  // garde donc dans une ref (mise à jour chaque rendu) et l'effet a un tableau
  // de dépendances vide.
  const refetchRef = useRef(refetch)
  refetchRef.current = refetch
  useEffect(() => {
    // Mode décoratif : le fond de page est inerte, aucun contrat réel derrière,
    // on n'ouvre jamais l'intervalle. Le hook reste appelé inconditionnellement
    // (même ordre de hooks) ; seul le CORPS de l'effet coupe court.
    if (decorative) return
    const id = setInterval(() => refetchRef.current(), 10_000)
    return () => clearInterval(id)
  }, [decorative])

  const openPopover = (el: SVGGraphicsElement, node: GlobeNode) => {
    const wrap = stageWrapRef.current
    if (!wrap) return
    const wrapRect = wrap.getBoundingClientRect()
    const elRect = el.getBoundingClientRect()
    const x = elRect.left + elRect.width / 2 - wrapRect.left
    const y = elRect.top - wrapRect.top
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
    setPopover({
      proposal: {
        id: node.id,
        description: node.description,
        proposer: node.proposer,
        currentRoundVoteCount: node.votes,
        blockNumber: node.blockNumber,
      },
      isOwner: node.isOwner,
      isAccount: node.isAccount,
      left: clamp(x + 16, 8, wrapRect.width - 260),
      top: clamp(y - 24, 8, wrapRect.height - 150),
    })
  }

  const initialR = (id: number) => shownRef.current.get(id) ?? 0

  // La scène SVG elle-même, identique dans les deux habillages (ses enfants
  // sont byte-à-byte ceux du chemin de vote). Seuls ses attributs de taille
  // varient selon `decorative` (cf. plus haut : slice + height 100%).
  const scene = (
          <svg
            viewBox={decorative ? `0 165 ${W} ${H - 165}` : `0 0 ${W} ${H}`}
            role="img"
            aria-label="Globe plasma des propositions autour du contrat de vote"
            preserveAspectRatio={decorative ? "xMidYMin slice" : undefined}
            style={
              decorative
                ? { width: "100%", height: "100%", display: "block" }
                : { width: "100%", aspectRatio: "5 / 3.4", display: "block" }
            }
            onClick={() => setPopover(null)}
          >
            <defs>
              <filter id="globeGlow" x="-80%" y="-80%" width="260%" height="260%">
                <feGaussianBlur stdDeviation="5" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <filter id="globeBigGlow" x="-120%" y="-120%" width="340%" height="340%">
                <feGaussianBlur stdDeviation="12" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <radialGradient id="coreGrad">
                <stop offset="0%" stopColor={PALETTE.azur} />
                <stop offset="100%" stopColor={PALETTE.azur} stopOpacity="0" />
              </radialGradient>
              {/* Le noyau lui-même : cyan de la bordure du bouton Reown au centre,
                  fondu vers l'azur au bord — le cœur s'éclaire de l'intérieur. */}
              <radialGradient id="coreDotGrad">
                <stop offset="0%" stopColor={PALETTE.cyan} />
                <stop offset="100%" stopColor={PALETTE.azur} />
              </radialGradient>
              <radialGradient id="nodeGrad">
                <stop offset="0%" stopColor="#d8fffb" />
                <stop offset="55%" stopColor={PALETTE.turquoise} />
                <stop offset="100%" stopColor={PALETTE.turquoiseDeep} />
              </radialGradient>
              {/* Le gagnant est un ORBE qui rayonne, pas un disque plein : le
                  dégradé s'éteint en transparence au bord (comme coreGrad), si
                  bien qu'avec globeGlow il bloome au lieu de faire un pâté. Le
                  #F2C746 reste la teinte dominante du pourtour (65 %), il ne
                  disparaît qu'au tout dernier bord. */}
              <radialGradient id="winnerGrad">
                <stop offset="0%" stopColor={PALETTE.goldLight} />
                <stop offset="35%" stopColor={PALETTE.gold} />
                <stop offset="65%" stopColor={PALETTE.goldDeep} />
                <stop offset="100%" stopColor={PALETTE.goldDeep} stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* filaments orphelins : le complément des nœuds jusqu'à dix, pour
                que le globe ne se dégarnisse jamais tant qu'il y a moins de dix
                propositions. */}
            {orphans.slice(0, orphanPoolSize).map((o) => (
              <path
                key={o.seed}
                ref={(el) => registerOrphan(o.seed, el)}
                fill="none"
                stroke={PALETTE.azur}
                strokeWidth={1.6}
                strokeLinejoin="round"
                opacity={0}
              />
            ))}

            {/* cœur incandescent : le contrat, halo puis noyau, toujours vivant.
                Le noyau est un dégradé cyan (bordure Reown) → azur, éclairé du
                dedans. */}
            <circle cx={CX} cy={CY} r={46} fill="url(#coreGrad)" opacity={0.3} />
            <circle cx={CX} cy={CY} r={12} fill="url(#coreDotGrad)" filter="url(#globeBigGlow)" />

            {/* filaments des propositions (sous les nœuds) */}
            {nodes.map((p) => (
              <path
                key={`fil-${p.id}`}
                ref={(el) => registerFilament(p.id, el)}
                fill="none"
                stroke={p.filamentStroke}
                strokeWidth={1.6}
                strokeLinejoin="round"
                opacity={p.dim ? 0.35 : 0.8}
              />
            ))}

            {/* nœuds : un par proposition, cliquables */}
            {nodes.map((p) => (
              <g
                key={`node-${p.id}`}
                className="cursor-pointer"
                tabIndex={0}
                role="button"
                aria-label={`Proposition ${p.id} : ${p.description.slice(0, 60)}`}
                onClick={(e) => {
                  e.stopPropagation()
                  openPopover(e.currentTarget, p)
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    openPopover(e.currentTarget, p)
                  }
                }}
              >
                <circle
                  ref={(el) => registerHalo(p.id, el)}
                  cx={p.x}
                  cy={p.y}
                  r={initialR(p.id) + 6}
                  fill="none"
                  stroke={p.haloStroke}
                  strokeWidth={p.haloWidth}
                  opacity={p.dim ? 0.35 : 1}
                />
                <circle
                  ref={(el) => registerNode(p.id, el)}
                  cx={p.x}
                  cy={p.y}
                  r={initialR(p.id)}
                  fill={p.fillWinner ? "url(#winnerGrad)" : "url(#nodeGrad)"}
                  filter="url(#globeGlow)"
                  opacity={p.dim ? 0.35 : 1}
                />
              </g>
            ))}
          </svg>
  )

  // Habillage DÉCORATIF : le svg emplit directement son conteneur, sans Card ni
  // rognage, sans alerte d'erreur, sans caption d'attente, sans popover. La
  // scène est inerte (aucun contrat réel), le fond de page ne fait que respirer.
  if (decorative) {
    return (
      <div ref={stageWrapRef} className="relative h-full w-full">
        {scene}
      </div>
    )
  }

  // Habillage de VOTE, inchangé (Voting.tsx) : Card + rognage 9/4 + caption +
  // popover, exactement comme avant l'ajout du mode décoratif.
  return (
    <Card>
      <CardContent className="flex flex-col gap-2 px-0">
        {isError && (
          <div className="px-4">
            <RetryAlert
              message="Impossible de lire les propositions du contrat."
              onRetry={refetch}
            />
          </div>
        )}
        <div ref={stageWrapRef} className="relative">
          {/*
            Rognage du bas VIDE du globe posé ICI, autour du SEUL <svg>, et non
            plus autour de tout PlasmaGlobe (côté Voting.tsx auparavant) : le
            popover est un frère du svg dans stageWrapRef, un `overflow-hidden`
            enveloppant tout le composant le coupait (bas de carte tronqué).
            Bonus : openPopover borne le popover à la hauteur de stageWrapRef,
            désormais réduite à la boîte rognée — le popover reste donc toujours
            dans la zone visible au lieu d'être placé dans le bas invisible.
          */}
          <div className="aspect-[9/4] w-full overflow-hidden">
          {scene}
          </div>

          {/* Un seul mot sobre sous le globe tant qu'il attend, dans le registre
              de l'état vide de RegistrationChain. */}
          {nodes.length === 0 && (
            <p className="px-4 pb-2 text-center text-xs text-muted-foreground">
              Aucune proposition déposée pour l&apos;instant. Le globe patiente.
            </p>
          )}

          {popover && (
            <div
              className="absolute z-20 max-w-[260px] rounded-[10px] border bg-popover p-3 text-sm text-popover-foreground shadow-lg"
              style={{ left: popover.left, top: popover.top, borderColor: PALETTE.azur }}
            >
              <div className="text-[0.64rem] tracking-[0.1em] text-muted-foreground uppercase">
                Proposition #{popover.proposal.id}
              </div>
              {/* La description est une VALEUR (Kanit), pas un intitulé. Le
                  contrat ne plafonne PAS sa longueur (gas mis à part) : une
                  chaîne sans borne peut arriver, on la tronque à 90 caractères
                  et on casse les mots trop longs. */}
              {/* Description plus menue que le corps Kanit courant (1,02rem
                  écrase par style en ligne) : dans un popover, elle n'a pas à
                  peser autant qu'une valeur de bandeau. */}
              <p
                className="value-kanit mt-1 leading-snug break-words"
                style={{ fontSize: "0.8rem" }}
              >
                {popover.proposal.description.length > 90
                  ? `${popover.proposal.description.slice(0, 90)}…`
                  : popover.proposal.description}
              </p>
              {/* Popover volontairement sobre : plus d'adresse d'auteur (il a
                  demandé moins d'informations). Dernière ligne = le compte de
                  voix (dès la session de vote, status >= 3) à gauche et le
                  triangle tout à droite, sur la MÊME ligne (`justify-between`).
                  Le triangle, nu et sans bordure (même facture que le lancement
                  de recherche), tend la proposition à la colonne PROPOSITIONS.
                  Sans voix (phases 1-2), la gauche reste vide, le triangle
                  garde sa place à droite. */}
              <div className="mt-2 flex items-center justify-between">
                {status !== undefined && status >= 3 ? (
                  <div>
                    <span className="value-kanit">{popover.proposal.currentRoundVoteCount}</span>
                    <span className="ml-1.5 text-[0.72rem] text-muted-foreground">voix</span>
                  </div>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => {
                    onFocusProposal(popover.proposal.id)
                    setPopover(null)
                  }}
                  aria-label="Voir le détail de la proposition"
                  className="cursor-pointer p-1"
                >
                  <Chevron open={false} direction="right" />
                </button>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default PlasmaGlobe
