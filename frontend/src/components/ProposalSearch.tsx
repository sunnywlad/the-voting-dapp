'use client'

import { useState } from "react"
import type { Address } from "viem"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { ProposalRow, buildRankById } from "@/components/ProposalList"
import { Chevron } from "@/components/VoterList"
import SectionLabel from "@/components/SectionLabel"
import { useCollapse } from "@/components/CollapseGroup"
import type { Proposal } from "@/hooks/useProposals"
import { PALETTE } from "@/lib/palette"

type BlockRange = { fromBlock: string; toBlock: string }

type ProposalSearchProps = {
  votingAddress: Address
  status: number | undefined
  proposals: Proposal[]
  isVoter: boolean
  hasVoted: boolean
  votedProposalId: number | undefined
  eligibleProposalIds: Set<number> | undefined
  refetch: () => void
  // Mode panneau (phase 1, cf. SectionMenu) : la carte reste ouverte en
  // permanence (le menu ne referme jamais une section, il en choisit une
  // autre), et son libellé devient un simple repère statique — plus un
  // bouton, puisqu'il n'y a plus rien à replier.
  panel?: boolean
  // Plein écran de la colonne (cf. Voting) : `multiColumn` densifie les
  // résultats en grille ; `fullWidth` oriente le triangle de bascule, posé
  // sous le champ ; `onToggleFullWidth` le déclenche. La bascule n'apparaît que
  // quand cette recherche a des résultats.
  multiColumn?: boolean
  fullWidth?: boolean
  onToggleFullWidth?: () => void
  // Total des votes exprimés au tour courant, dénominateur du pourcentage
  // affiché sur chaque carte (cf. ProposalList).
  totalVotes?: number
}

/**
 * Recherche d'une proposition, par deux critères indépendants qui se
 * COMPOSENT (ET logique) quand tous deux ont été lancés : la date d'ajout, et
 * l'AUTEUR (l'adresse qui l'a déposée) — sœur exacte de VoterSearch (même
 * grammaire de carte repliable, même triangle couché qui lance chaque
 * recherche, mêmes deux critères date + identité).
 *
 * AUCUNE lecture de chaîne, pour l'un comme pour l'autre : useProposals
 * charge déjà TOUTES les ProposalRegistered du vote, chacune avec son
 * `proposer` (le deuxième argument indexé de l'event) ET son `blockNumber`
 * (le bloc d'ajout) — les deux recherches ne font donc que filtrer ce qu'on
 * tient déjà en mémoire dans `proposals`. Le seul aller-retour réseau du
 * composant est le pont date → bloc, qui passe par /api/block-by-date : la
 * clé Etherscan vit côté serveur et n'a pas d'allowlist d'origine, elle ne
 * peut pas descendre dans le bundle (cf. le route handler). La recherche par
 * auteur, elle, ne déclenche RIEN : un simple filtre synchrone sur
 * `proposals`. `proposer` étant un topic indexé, un getLogs filtré côté nœud
 * (topics: [null, proposerHash]) serait TOUT AUSSI possible pour ce
 * deuxième critère — mais inutile ici : la totalité des propositions est
 * déjà en mémoire (chargée pour ProposalList), la refiltrer sur place coûte
 * un `Array.filter`, pas un aller-retour RPC.
 *
 * La journée choisie est bornée dans le fuseau LOCAL de l'utilisateur (minuit
 * à minuit), pas en UTC : il cherche « le 14 juillet » tel qu'il l'a vécu, et
 * un ajout de 23 h heure de Paris ne doit pas basculer au lendemain.
 */
const ProposalSearch = ({
  votingAddress,
  status,
  proposals,
  isVoter,
  hasVoted,
  votedProposalId,
  eligibleProposalIds,
  refetch,
  panel = false,
  multiColumn = false,
  fullWidth = false,
  onToggleFullWidth,
  totalVotes,
}: ProposalSearchProps) => {
  const [day, setDay] = useState("")
  const [range, setRange] = useState<BlockRange | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [isSearching, setIsSearching] = useState(false)
  // Texte tapé (authorText) vs critère réellement lancé (authorQuery) : même
  // discipline que VoterSearch, pour que la liste ne bouge qu'au clic sur le
  // triangle, jamais à chaque frappe.
  const [authorText, setAuthorText] = useState("")
  const [authorQuery, setAuthorQuery] = useState<string | undefined>(undefined)
  // Troisième critère, "voix ≥ x" : même discipline texte tapé / requête
  // lancée que l'auteur, mais numérique et gaté par `status >= 3` (les votes
  // n'existent qu'à partir de la phase 3, cf. le rendu plus bas).
  const [minVotesText, setMinVotesText] = useState("")
  const [minVotesQuery, setMinVotesQuery] = useState<number | undefined>(undefined)
  // Repliée par défaut, comme la carte électeurs qu'elle imite : peu
  // d'information au repos, le triangle seul annonce qu'il y a quelque chose
  // à ouvrir. Membre de l'accordéon de la page (CollapseGroup posé par
  // Voting.tsx).
  // Appelé inconditionnellement (règle des hooks) même en mode panneau, où sa
  // valeur ne sert simplement pas : la carte y est toujours ouverte.
  const { expanded, toggle } = useCollapse("proposal-search")
  const isOpen = panel || expanded
  // Rang GLOBAL sur toutes les propositions, pas sur les seuls résultats
  // filtrés : même classement que ProposalList.
  const rankById = buildRankById(proposals)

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
      // croire à une absence de propositions.
      setError(err instanceof Error ? err.message : "La recherche a échoué.")
    } finally {
      setIsSearching(false)
    }
  }

  // Lance le critère auteur : une chaîne vide n'est pas une recherche (elle
  // matcherait tout le monde), donc pas d'effet, comme `search` qui renonce
  // sans date choisie.
  const searchByAuthor = () => {
    const trimmed = authorText.trim()
    if (!trimmed) return
    setAuthorQuery(trimmed)
  }

  // Lance le critère "voix ≥ x" : une entrée vide ou non numérique n'est pas
  // une recherche, même renoncement que `search`/`searchByAuthor`.
  const searchByMinVotes = () => {
    const parsed = Number(minVotesText)
    if (minVotesText.trim() === "" || Number.isNaN(parsed)) return
    setMinVotesQuery(parsed)
  }

  // `found` reste `undefined` tant qu'AUCUN des trois critères n'a jamais été
  // lancé — sitôt l'un des trois actif, chaque proposition est jugée sur
  // celui (ou ceux) réellement lancé(s), les autres ne filtrant rien tant
  // qu'ils n'ont pas encore parlé : c'est la composition en ET, chaque
  // triangle ne touchant que son propre critère, les autres gardant leur
  // dernière valeur. Même discipline que VoterSearch.
  const found =
    range !== undefined || authorQuery !== undefined || minVotesQuery !== undefined
      ? proposals.filter((p) => {
          const matchesDate = range
            ? p.blockNumber >= BigInt(range.fromBlock) && p.blockNumber <= BigInt(range.toBlock)
            : true
          const matchesAuthor = authorQuery
            ? p.proposer.toLowerCase().includes(authorQuery.toLowerCase())
            : true
          const matchesVotes =
            minVotesQuery !== undefined ? p.currentRoundVoteCount >= minVotesQuery : true
          return matchesDate && matchesAuthor && matchesVotes
        })
      : undefined

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        {/* La ligne entière ouvre et referme la recherche, comme celle des
            électeurs — sauf en mode panneau, où la carte ne se replie plus
            jamais : le libellé y redevient un simple repère statique. */}
        {panel ? (
          <SectionLabel>Rechercher une proposition</SectionLabel>
        ) : (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={toggle}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
          >
            <SectionLabel>Rechercher une proposition</SectionLabel>
            <Chevron open={expanded} />
          </button>
        )}

        {isOpen && (
          /*
            Même grille à trois colonnes (mot-clé / champ / triangle) que
            VoterSearch : le fantôme du titre mesure les deux premières
            (`col-span-2`, invisible et sans hauteur), la colonne "mot" se
            cale sur le libellé, la colonne "champ" s'étire jusqu'au bord
            droit du titre. Le triangle vit dans la troisième colonne, hors
            mesure.
          */
          <div className="grid w-fit grid-cols-[auto_1fr_auto] items-center gap-2">
            {/* Le fantôme porte la MÊME classe que le libellé, sans quoi ses
                métriques (corps, graisse, interlettrage) pourraient diverger
                de celles qu'il est censé mesurer. */}
            <span aria-hidden className="label-caps invisible h-0 overflow-hidden col-span-2">
              Rechercher une proposition
            </span>
            {/* La première rangée doit être BOUCHÉE : le fantôme n'en couvre
                que les deux premières cellules, et l'auto-placement jetterait
                sinon le mot-clé dans la troisième, celle du triangle. */}
            <span aria-hidden className="h-0" />

            <span className="shrink-0 text-sm text-foreground">date d&apos;ajout</span>
            {/* Le champ reste grisé tant qu'il est vide (le "jj/mm/aaaa" du
                navigateur n'est pas un placeholder qu'on puisse styler
                autrement), et reprend l'encre normale dès qu'une date est
                choisie. `min-w-0 w-full` : sous `w-fit`, la piste `1fr` sans
                ce filet se dimensionnerait à son max-content et
                collapserait plutôt que d'occuper la colonne — jamais de
                largeur en pixels ici. */}
            <Input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              disabled={isSearching}
              style={{ borderColor: PALETTE.cyan }}
              className={`min-w-0 w-full ${day ? "" : "text-muted-foreground"}`}
            />
            {/* Le triangle couché lance CE critère : même dessin, autre
                orientation, donc autre action — et il ne touche qu'à
                `range`, l'autre critère garde sa dernière valeur lancée. */}
            <button
              type="button"
              onClick={search}
              disabled={!day || isSearching}
              aria-label="Chercher les propositions ajoutées ce jour-là"
              className="cursor-pointer p-1 disabled:cursor-default"
            >
              <Chevron open={false} direction="right" />
            </button>

            <span className="shrink-0 text-sm text-foreground">auteur</span>
            {/* `min-w-0 w-full` : sous `w-fit`, la piste `1fr` sans ce filet
                se dimensionnerait à son max-content et collapserait plutôt
                que d'occuper la colonne — jamais de largeur en pixels ici. */}
            <Input
              type="text"
              placeholder="0x…"
              value={authorText}
              onChange={(e) => setAuthorText(e.target.value)}
              style={{ borderColor: PALETTE.cyan }}
              className="min-w-0 w-full"
            />
            {/* Triangle couché : lance CE critère, une action qui pousse en
                avant plutôt qu'un bouton texte. */}
            <button
              type="button"
              onClick={searchByAuthor}
              disabled={!authorText.trim()}
              aria-label="Chercher les propositions de cet auteur"
              className="cursor-pointer p-1 disabled:cursor-default"
            >
              <Chevron open={false} direction="right" />
            </button>

            {/* Troisième critère, "voix ≥ x" : les votes n'existent qu'à
                partir de la phase 3 (session de vote ouverte), la ligne
                n'apparaît donc pas avant — sans quoi le champ serait actif
                sur un compteur qui vaut toujours 0. */}
            {status !== undefined && status >= 3 && (
              <>
                <span className="shrink-0 text-sm text-foreground">voix ≥</span>
                <Input
                  type="number"
                  min="0"
                  value={minVotesText}
                  onChange={(e) => setMinVotesText(e.target.value)}
                  style={{ borderColor: PALETTE.cyan }}
                  className="min-w-0 w-full"
                />
                <button
                  type="button"
                  onClick={searchByMinVotes}
                  disabled={minVotesText.trim() === ""}
                  aria-label="Chercher les propositions par nombre minimum de voix"
                  className="cursor-pointer p-1 disabled:cursor-default"
                >
                  <Chevron open={false} direction="right" />
                </button>
              </>
            )}
          </div>
        )}

        {isOpen && error && (
          <Alert>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/*
          `found` reste `undefined` tant qu'aucun des deux critères n'a
          jamais été lancé : "pas encore cherché" et "aucun résultat" sont
          deux affirmations distinctes, la même discipline que VoterSearch.
          Le message couvre maintenant les deux critères (seuls, ou
          composés), d'où une formulation vraie dans les deux cas.
        */}
        {isOpen && found?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Aucune proposition ne correspond.
          </p>
        )}
        {/* Bascule d'ENTRÉE en plein écran, propre à cette recherche : sous le
            champ, au-dessus des résultats, seulement en mode tiers et quand la
            recherche a des résultats. La SORTIE, elle, se fait par le triangle de
            tête de colonne (cf. Voting) — d'où la disparition de celui-ci en
            plein écran. */}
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
                ? "grid grid-cols-1 items-start gap-3 sm:grid-cols-2 xl:grid-cols-3"
                : "flex flex-col gap-3"
            }
          >
            {found.map((proposal) => (
              <ProposalRow
                key={proposal.id}
                votingAddress={votingAddress}
                status={status}
                proposal={proposal}
                isVoter={isVoter}
                hasVoted={hasVoted}
                votedProposalId={votedProposalId}
                eligibleProposalIds={eligibleProposalIds}
                refetch={refetch}
                rank={rankById.get(proposal.id)}
                rankTotal={proposals.length}
                totalVotes={totalVotes}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default ProposalSearch
