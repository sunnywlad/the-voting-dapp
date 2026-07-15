'use client'

import { useState } from "react"
import type { Address } from "viem"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { VoterRow, Chevron } from "@/components/VoterList"
import SectionLabel from "@/components/SectionLabel"
import { useCollapse } from "@/components/CollapseGroup"
import type { VoterEntry } from "@/hooks/useVoters"
import { PALETTE } from "@/lib/palette"

type VoterSearchProps = {
  votingAddress: Address
  currentRound: number | undefined
  entries: VoterEntry[]
  // Phase courante : gate les deux nouveaux critères (vote, dépôt), qui ne
  // sont pertinents qu'à partir d'une certaine phase (cf. leurs rendus plus
  // bas).
  status?: number
  // Adresses (lowercased) ayant voté au tour EN COURS (cf. useProposals) :
  // sert au critère "a voté au dernier tour", une checkbox à effet immédiat.
  votersCurrentRound?: Set<string>
  // Nombre de propositions déposées par électeur (clé = proposer.toLowerCase()) :
  // sert au critère "a déposé exactement x propositions" (cf. Voting.tsx, qui
  // le construit depuis proposalsQuery.proposals).
  depositIdsByProposer?: Map<string, number[]>
  // Mode panneau (phase 1, cf. SectionMenu) : la carte reste ouverte en
  // permanence (le menu ne referme jamais une section, il en choisit une
  // autre), et son libellé devient un simple repère statique — plus un
  // bouton, puisqu'il n'y a plus rien à replier.
  panel?: boolean
  // Plein écran de la colonne (cf. Voting) : `multiColumn` densifie les
  // résultats en grille ; `fullWidth` oriente le triangle de bascule posé sous
  // le champ ; `onToggleFullWidth` le déclenche. La bascule n'apparaît que quand
  // cette recherche a des résultats.
  multiColumn?: boolean
  fullWidth?: boolean
  onToggleFullWidth?: () => void
}

type BlockRange = { fromBlock: string; toBlock: string }

/**
 * Recherche d'un électeur, par deux critères indépendants qui se COMPOSENT
 * (ET logique) quand tous deux ont été lancés : la date d'ajout, et
 * l'adresse (sous-chaîne, casse ignorée).
 *
 * AUCUNE lecture de chaîne, pour l'un comme pour l'autre : useVoters charge
 * déjà TOUS les VoterRegistered du vote (du bloc de déploiement au dernier,
 * par tranches), chacun avec son blockNumber ET son adresse — les deux
 * recherches ne font donc que filtrer ce qu'on tient déjà en mémoire. Le
 * seul aller-retour réseau du composant est le pont date → bloc, qui passe
 * par /api/block-by-date : la clé Etherscan vit côté serveur et n'a pas
 * d'allowlist d'origine, elle ne peut pas descendre dans le bundle (cf. le
 * route handler). La recherche par adresse, elle, ne déclenche RIEN : un
 * simple filtre synchrone sur `entries`.
 *
 * La journée choisie est bornée dans le fuseau LOCAL de l'utilisateur (minuit à
 * minuit), pas en UTC : il cherche « le 14 juillet » tel qu'il l'a vécu, et un
 * ajout de 23 h heure de Paris ne doit pas basculer au lendemain.
 */
const VoterSearch = ({
  votingAddress,
  currentRound,
  entries,
  status,
  votersCurrentRound,
  depositIdsByProposer,
  panel = false,
  multiColumn = false,
  fullWidth = false,
  onToggleFullWidth,
}: VoterSearchProps) => {
  const [day, setDay] = useState("")
  const [range, setRange] = useState<BlockRange | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [isSearching, setIsSearching] = useState(false)
  // Texte tapé (addressText) vs critère réellement lancé (addressQuery) :
  // même discipline que day/range, pour que la liste ne bouge qu'au clic sur
  // le triangle, jamais à chaque frappe.
  const [addressText, setAddressText] = useState("")
  const [addressQuery, setAddressQuery] = useState<string | undefined>(undefined)
  // Checkbox "a voté au dernier tour" : SEUL critère à effet immédiat, pas de
  // triangle — une case à cocher n'a pas besoin d'un geste de lancement
  // séparé, contrairement à un champ texte qu'on pourrait vouloir corriger
  // avant de lancer.
  const [votedOnly, setVotedOnly] = useState(false)
  // "a déposé exactement x propositions" : même discipline texte tapé /
  // requête lancée que l'adresse, triangle-lancé.
  const [depositText, setDepositText] = useState("")
  const [depositQuery, setDepositQuery] = useState<number | undefined>(undefined)
  const [selected, setSelected] = useState<Address | undefined>(undefined)
  // Repliée par défaut, comme la liste : peu d'information au repos, le
  // triangle seul annonce qu'il y a quelque chose à ouvrir. Membre de
  // l'accordéon de la page (CollapseGroup posé par Voting.tsx), au même titre
  // que la carte Électeurs qu'elle jouxte.
  // Appelé inconditionnellement (règle des hooks) même en mode panneau, où sa
  // valeur ne sert simplement pas : la carte y est toujours ouverte.
  const { expanded, toggle } = useCollapse("voter-search")
  const isOpen = panel || expanded

  const search = async () => {
    if (!day) return
    setIsSearching(true)
    setError(undefined)
    setRange(undefined)
    try {
      const start = new Date(`${day}T00:00:00`)
      const end = new Date(`${day}T23:59:59`)
      const params = new URLSearchParams({
        from: String(Math.floor(start.getTime() / 1000)),
        to: String(Math.floor(end.getTime() / 1000)),
      })
      const res = await fetch(`/api/block-by-date?${params}`)
      const body = await res.json()
      if (!res.ok) throw new Error(body.error ?? "La recherche a échoué.")
      setRange(body as BlockRange)
    } catch (err) {
      // Une date postérieure au dernier bloc miné n'existe pas encore pour
      // Etherscan, qui répond en erreur : on le dit plutôt que de laisser
      // croire à une absence d'électeurs.
      setError(err instanceof Error ? err.message : "La recherche a échoué.")
    } finally {
      setIsSearching(false)
    }
  }

  // Lance le critère adresse : une chaîne vide n'est pas une recherche (elle
  // matcherait tout le monde), donc pas d'effet, comme `search` qui renonce
  // sans date choisie.
  const searchByAddress = () => {
    const trimmed = addressText.trim()
    if (!trimmed) return
    setAddressQuery(trimmed)
  }

  // Lance le critère "propositions déposées" : une entrée vide ou non
  // numérique n'est pas une recherche, même renoncement que
  // `search`/`searchByAddress`. 0 est une valeur valide (électeurs n'ayant
  // rien déposé), donc on ne teste que la chaîne, pas la valeur parsée.
  const searchByDeposit = () => {
    const parsed = Number(depositText)
    if (depositText.trim() === "" || Number.isNaN(parsed)) return
    setDepositQuery(parsed)
  }

  // `found` reste `undefined` tant qu'AUCUN des quatre critères n'a jamais
  // été lancé — sitôt l'un des quatre actif, chaque électeur est jugé sur
  // celui (ou ceux) réellement lancé(s), les autres ne filtrant rien tant
  // qu'ils n'ont pas encore parlé : c'est la composition en ET, chaque
  // triangle (ou la case, pour le vote) ne touchant que son propre critère,
  // les autres gardant leur dernière valeur.
  const found =
    range !== undefined || addressQuery !== undefined || votedOnly || depositQuery !== undefined
      ? entries.filter((e) => {
          const addrLower = e.address.toLowerCase()
          const matchesDate = range
            ? e.blockNumber >= BigInt(range.fromBlock) && e.blockNumber <= BigInt(range.toBlock)
            : true
          const matchesAddress = addressQuery
            ? e.address.toLowerCase().includes(addressQuery.toLowerCase())
            : true
          const matchesVoted = votedOnly ? (votersCurrentRound?.has(addrLower) ?? false) : true
          const matchesDeposit =
            depositQuery !== undefined
              ? (depositIdsByProposer?.get(addrLower)?.length ?? 0) === depositQuery
              : true
          return matchesDate && matchesAddress && matchesVoted && matchesDeposit
        })
      : undefined

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        {/* La ligne entière ouvre et referme la recherche, comme celle des
            électeurs au-dessus — sauf en mode panneau, où la carte ne se
            replie plus jamais : le libellé y redevient un simple repère
            statique. */}
        {panel ? (
          <SectionLabel>Rechercher un électeur</SectionLabel>
        ) : (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={toggle}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
          >
            <SectionLabel>Rechercher un électeur</SectionLabel>
            <Chevron open={expanded} />
          </button>
        )}

        {isOpen && (
          /*
            Une grille à trois colonnes (mot-clé / champ / triangle), commune
            aux deux lignes : le fantôme du titre mesure les deux premières
            (`col-span-2`, invisible et sans hauteur), donc la colonne "mot"
            se cale sur le plus large des deux libellés et la colonne "champ"
            s'étire jusqu'à ce que le bord droit tombe exactement sur la
            dernière lettre du titre — quelles que soient la police et la
            langue, aucune largeur en pixels à deviner ni à maintenir. Le
            triangle vit dans la troisième colonne, hors mesure, un par ligne.
          */
          <div className="grid w-fit grid-cols-[auto_1fr_auto] items-center gap-2">
            {/* Le fantôme porte la MÊME classe que le libellé, sans quoi ses
                métriques (corps, graisse, interlettrage) pourraient diverger
                de celles qu'il est censé mesurer. */}
            <span aria-hidden className="label-caps invisible h-0 overflow-hidden col-span-2">
              Rechercher un électeur
            </span>
            {/* La première rangée doit être BOUCHÉE : le fantôme n'en couvre que
                les deux premières cellules, et l'auto-placement jetterait sinon
                le premier mot-clé dans la troisième, celle du triangle — toute
                la grille glisserait alors d'une cellule. */}
            <span aria-hidden className="h-0" />

            <span className="shrink-0 text-sm text-foreground">date d&apos;ajout</span>
            {/* Le champ reste grisé tant qu'il est vide (le "jj/mm/aaaa" du
                navigateur n'est pas un placeholder qu'on puisse styler
                autrement), et reprend l'encre normale dès qu'une date est
                choisie. Sa bordure est celle d'une ligne d'électeur.
                `min-w-0 w-full` : sous `w-fit`, la piste `1fr` sans ce filet
                se dimensionnerait à son max-content et collapserait plutôt
                que d'occuper la colonne — jamais de largeur en pixels ici. */}
            <Input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              disabled={isSearching}
              style={{ borderColor: PALETTE.cyan }}
              className={`min-w-0 w-full ${day ? "" : "text-muted-foreground"}`}
            />
            {/* Le triangle couché lance CE critère : même dessin, autre
                orientation, donc autre action — et il ne touche qu'à `range`,
                l'autre critère garde sa dernière valeur lancée. */}
            <button
              type="button"
              onClick={search}
              disabled={!day || isSearching}
              aria-label="Chercher les électeurs ajoutés ce jour-là"
              className="cursor-pointer p-1 disabled:cursor-default"
            >
              <Chevron open={false} direction="right" />
            </button>

            <span className="shrink-0 text-sm text-foreground">adresse</span>
            <Input
              type="text"
              placeholder="0x…"
              value={addressText}
              onChange={(e) => setAddressText(e.target.value)}
              style={{ borderColor: PALETTE.cyan }}
              className="min-w-0 w-full"
            />
            <button
              type="button"
              onClick={searchByAddress}
              disabled={!addressText.trim()}
              aria-label="Chercher les électeurs par adresse"
              className="cursor-pointer p-1 disabled:cursor-default"
            >
              <Chevron open={false} direction="right" />
            </button>

            {/* "propositions déposées" : n'a de sens qu'à partir de la phase
                1 (dépôt ouvert), et seulement si Voting.tsx fournit la carte
                (dérivée de proposalsQuery.proposals). */}
            {status !== undefined && status >= 1 && depositIdsByProposer && (
              <>
                <span className="shrink-0 text-sm text-foreground">propositions déposées</span>
                <Input
                  type="number"
                  min="0"
                  value={depositText}
                  onChange={(e) => setDepositText(e.target.value)}
                  style={{ borderColor: PALETTE.cyan }}
                  className="min-w-0 w-full"
                />
                <button
                  type="button"
                  onClick={searchByDeposit}
                  disabled={depositText.trim() === ""}
                  aria-label="Chercher les électeurs par nombre de propositions déposées"
                  className="cursor-pointer p-1 disabled:cursor-default"
                >
                  <Chevron open={false} direction="right" />
                </button>
              </>
            )}
          </div>
        )}

        {/* "a voté au dernier tour" : SEUL critère à effet immédiat (pas de
            triangle), n'a de sens qu'à partir de la phase 3 (votes possibles)
            et seulement si Voting.tsx fournit l'ensemble des votants du tour
            courant (cf. useProposals). */}
        {isOpen && status !== undefined && status >= 3 && votersCurrentRound && (
          <div className="flex items-center gap-2">
            <span
              className="inline-flex items-center rounded-sm"
              style={{ border: `1px solid ${PALETTE.cyan}` }}
            >
              <input
                type="checkbox"
                id="voted-only"
                checked={votedOnly}
                onChange={(e) => setVotedOnly(e.target.checked)}
                style={{ accentColor: PALETTE.cyan }}
              />
            </span>
            <label htmlFor="voted-only" className="cursor-pointer text-sm text-foreground">
              a voté au dernier tour
            </label>
          </div>
        )}

        {isOpen && error && (
          <Alert>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/*
          `found` reste `undefined` tant qu'aucun des deux critères n'a jamais
          été lancé : une liste vide et « pas encore cherché » sont deux
          affirmations distinctes, la même discipline que partout ailleurs
          ici. Le message couvre maintenant les deux critères (seuls, ou
          composés), d'où une formulation vraie dans les deux cas.
        */}
        {isOpen && found?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Aucun électeur ne correspond.
          </p>
        )}
        {/* Bascule d'ENTRÉE en plein écran, propre à cette recherche : sous le
            champ, au-dessus des résultats, seulement en mode tiers et quand la
            recherche a des résultats. La SORTIE se fait par le triangle de tête
            de colonne (cf. Voting). */}
        {isOpen && onToggleFullWidth && !fullWidth && found && found.length > 0 && (
          <div className="flex">
            <button
              type="button"
              onClick={onToggleFullWidth}
              aria-label="Afficher les résultats en plein écran"
              className="cursor-pointer p-1"
            >
              <Chevron open={false} direction="left" />
            </button>
          </div>
        )}
        {isOpen && found && found.length > 0 && (
          <div
            className={
              multiColumn
                ? "grid grid-cols-1 items-start gap-2 sm:grid-cols-2 xl:grid-cols-3"
                : "flex flex-col gap-2"
            }
          >
            {found.map((entry) => (
              <VoterRow
                key={entry.address}
                votingAddress={votingAddress}
                currentRound={currentRound}
                entry={entry}
                isSelected={selected === entry.address}
                onToggle={() =>
                  setSelected((current) => (current === entry.address ? undefined : entry.address))
                }
                depositIdsByProposer={depositIdsByProposer}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default VoterSearch
