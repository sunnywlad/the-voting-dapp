'use client'

import { useEffect, useMemo, useRef, useState } from "react"
import type { Address } from "viem"
import { Card, CardHeader, CardContent } from "@/components/ui/card"
import RetryAlert from "@/components/RetryAlert"
import SectionLabel from "@/components/SectionLabel"
import { Chevron } from "@/components/VoterList"
import { useCollapse } from "@/components/CollapseGroup"
import type { Proposal } from "@/hooks/useProposals"
import { shortAddress } from "@/lib/utils"
import { PALETTE } from "@/lib/palette"

// Rang par voix décroissantes, égalités partagées (ranking de compétition
// standard) : rang = 1 + (nombre de propositions à voix strictement
// supérieures), calculé sur la liste COMPLÈTE des propositions. Réutilisé par
// ProposalSearch pour un rang global cohérent avec ProposalList.
//
// Tri d'une copie par voix décroissantes, puis UN SEUL parcours qui assigne le
// rang : une proposition partage le rang de la précédente si elle a le même
// nombre de voix, sinon elle prend rang = index+1 (position dans le tri
// décroissant, qui vaut exactement 1 + le nombre de propositions
// strictement supérieures). O(n log n) au lieu du O(n²) d'un filter par
// proposition.
export const buildRankById = (proposals: Proposal[]): Map<number, number> => {
  const sorted = [...proposals].sort((a, b) => b.currentRoundVoteCount - a.currentRoundVoteCount)
  const m = new Map<number, number>()
  let rank = 0
  let previousVotes: number | undefined
  sorted.forEach((p, i) => {
    if (previousVotes === undefined || p.currentRoundVoteCount !== previousVotes) {
      rank = i + 1
    }
    m.set(p.id, rank)
    previousVotes = p.currentRoundVoteCount
  })
  return m
}

type ProposalListProps = {
  votingAddress: Address
  status: number | undefined
  currentRound: number | undefined
  proposals: Proposal[]
  isLoading: boolean
  isError: boolean
  isVoter: boolean
  hasVoted: boolean
  votedProposalId: number | undefined
  eligibleProposalIds: Set<number> | undefined
  refetch: () => void
  // Proposition mise en avant depuis le globe (PlasmaGlobe, phase 1 seulement) :
  // la ligne correspondante défile jusqu'à être visible et passe sa bordure de
  // cyan à azur. Aucun autre changement — le libellé ne s'allume pas, le texte
  // ne change pas de teinte : la grammaire du site n'admet pas d'exception.
  focusedProposalId?: number
  // Mode panneau (phase 1, cf. SectionMenu) : le menu porte déjà le nom et le
  // compte de la section, la carte ne doit donc plus les répéter — pas
  // d'en-tête du tout, et le corps toujours visible (une section choisie dans
  // un menu à sélection unique n'est jamais "repliée").
  panel?: boolean
  // Grille multi-colonnes (plein écran, cf. Voting) : densifie la liste pour
  // voir un maximum de propositions d'un coup. Seules les RANGÉES passent en
  // grille ; alertes et messages gardent la pleine largeur.
  multiColumn?: boolean
  // Total des votes exprimés au tour courant (GENESIS compris, cf.
  // currentRoundTotalVotes du hook) : dénominateur du pourcentage affiché sur
  // chaque carte.
  totalVotes?: number
}

export type ProposalRowProps = {
  votingAddress: Address
  status: number | undefined
  proposal: Proposal
  isVoter: boolean
  hasVoted: boolean
  votedProposalId: number | undefined
  eligibleProposalIds: Set<number> | undefined
  refetch: () => void
  focused?: boolean
  // Rang (compétition standard, égalités partagées) de cette proposition sur
  // l'ensemble des propositions, et taille de cet ensemble pour l'afficher
  // "rang/total". Voir buildRankById.
  rank?: number
  rankTotal?: number
  // Total des votes exprimés au tour courant, dénominateur du pourcentage.
  totalVotes?: number
}

/**
 * Une carte de proposition, extraite pour être partagée telle quelle entre
 * ProposalList (la liste complète) et ProposalSearch (les seuls résultats
 * d'une recherche par auteur) — même geste que VoterRow/VoterList/
 * VoterSearch. Le vote n'est plus déclenché depuis cette carte (retour
 * arrière : c'est désormais VotePanel, un formulaire à saisie du numéro, cf.
 * SectionMenu "Voter") — la carte redevient pure lecture, plus de
 * useVotingWrite ici.
 */
export const ProposalRow = ({
  votingAddress,
  status,
  proposal,
  isVoter,
  hasVoted,
  votedProposalId,
  eligibleProposalIds,
  refetch,
  focused = false,
  rank,
  rankTotal,
  totalVotes,
}: ProposalRowProps) => {
  const hasVotedForThis = hasVoted && votedProposalId === proposal.id
  // Repli du détail, local à la carte (chaque proposition s'ouvre indépendamment).
  const [expanded, setExpanded] = useState(false)

  // Défilement jusqu'à la ligne mise en avant, une fois seulement quand elle le
  // devient (block "nearest" : on l'amène dans le champ sans recentrer la page).
  const rowRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (focused) rowRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [focused])

  // Détail dans la même police que celui d'un électeur : Kanit sourd, une ligne
  // par donnée. L'auteur y vit désormais (il était en clair sous la carte).
  const detail = (
    <div className="value-kanit flex flex-col gap-1 text-sm text-foreground">
      <span>Auteur : {shortAddress(proposal.proposer)}</span>
      {status !== undefined && status >= 3 && (
        <span>Voix au tour courant : {proposal.currentRoundVoteCount}</span>
      )}
      {status !== undefined && status >= 3 && rank !== undefined && rankTotal !== undefined && (
        <span>Rang : {rank === 1 ? "1er" : `${rank}e`}/{rankTotal}</span>
      )}
      {status !== undefined && status >= 3 && totalVotes !== undefined && totalVotes > 0 && (
        <span>Part : {Math.round((proposal.currentRoundVoteCount / totalVotes) * 100)}&nbsp;%</span>
      )}
    </div>
  )

  return (
    <div
      ref={rowRef}
      className="flex flex-col gap-2 rounded-lg border p-3"
      style={{
        borderColor: focused ? PALETTE.azur : PALETTE.cyan,
        borderWidth: focused ? 2 : undefined,
      }}
    >
      {/* La LIGNE ENTIÈRE ouvre et referme le détail, chevron compris — même
          grammaire que VoterRow (la description reste toujours visible, comme
          l'adresse d'un électeur ; le détail se déplie dessous). */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full cursor-pointer items-start justify-between gap-2 text-left"
      >
        <span className="flex flex-col gap-1">
          <span className="flex items-center gap-2">
            <span className="value-kanit">#{proposal.id}</span>
            {/* « Votée » est une INFORMATION (l'électeur a voté pour celle-ci),
                pas un intitulé : Kanit dans l'encre, jamais le bleu réservé aux
                libellés. */}
            {hasVotedForThis && <span className="value-kanit text-sm">Votée</span>}
          </span>
          {/* La description est une VALEUR, pas un intitulé : Kanit. Repliée,
              elle se borne à sa PREMIÈRE LIGNE (line-clamp-1) — le but est d'en
              lister beaucoup d'un coup ; dépliée, elle s'ouvre en entier (le
              contrat ne plafonne pas sa longueur, d'où break-words pour ne
              jamais pousser la carte hors de sa colonne). */}
          <span className={`value-kanit break-words ${expanded ? "block" : "line-clamp-1"}`}>
            {proposal.description}
          </span>
        </span>
        {/* Chevron d'agrandissement, petit comme sur une ligne d'électeur. */}
        <Chevron open={expanded} size={11} />
      </button>

      {/* Le détail grandit DANS la carte (dans le flux), la même carte
          s'agrandit — jamais une seconde carte. La grille étant en `items-start`
          (cf. ProposalList), déplier une carte n'étire pas ses voisines de
          rangée : elles gardent leur hauteur. */}
      {expanded && detail}
    </div>
  )
}

/**
 * Liste des propositions reconstruite depuis les events ProposalRegistered
 * (useProposals, appelé une fois dans Voting.tsx et passé en props ici pour
 * éviter un double getLogs). Lisible par n'importe qui connecté ou non :
 * ProposalRegistered ne porte aucun modifier, contrairement à l'ancien
 * getOneProposal onlyVoters — l'ancien avis "isReadable: false" n'a donc plus
 * lieu d'être, tout le monde voit toujours la liste.
 *
 * Le vote (setVote) ne se fait plus depuis cette liste : c'est VotePanel, un
 * onglet à part (section "vote" du SectionMenu), qui le porte désormais par
 * saisie du numéro de proposition.
 */
const ProposalList = ({
  votingAddress,
  status,
  currentRound,
  proposals,
  isLoading,
  isError,
  isVoter,
  hasVoted,
  votedProposalId,
  eligibleProposalIds,
  refetch,
  focusedProposalId,
  panel = false,
  multiColumn = false,
  totalVotes,
}: ProposalListProps) => {
  // Repliée par défaut, comme la liste d'électeurs : peu d'information au
  // repos, le triangle seul annonce qu'il y a quelque chose à ouvrir. L'état
  // n'est plus local : cette carte fait partie de l'accordéon de la page
  // (CollapseGroup posé par Voting.tsx), en ouvrir une referme les autres.
  // Appelé inconditionnellement (règle des hooks) même en mode panneau, où sa
  // valeur ne sert simplement pas.
  const { expanded, toggle } = useCollapse("proposals")
  const isOpen = panel || expanded
  const rankById = useMemo(() => buildRankById(proposals), [proposals])

  return (
    <Card>
      {!panel && (
        <CardHeader>
          {/* La LIGNE ENTIÈRE ouvre et referme la liste, jamais le seul chevron
              (même grammaire que VoterList/VoterSearch). */}
          <button
            type="button"
            aria-expanded={expanded}
            onClick={toggle}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
          >
            <span className="flex items-baseline">
              <SectionLabel className="mr-2">Propositions</SectionLabel>
              <span className="value-kanit">{proposals.length}</span>
            </span>
            <Chevron open={expanded} />
          </button>
        </CardHeader>
      )}
      {isOpen && (
        <CardContent className="flex flex-col gap-3">
          {/* Easter egg : le chat remplace le message de chargement dans les
              cartes électeur/proposition (le texte libre, lui, reste en
              Baskerville ailleurs). Fond blanc du mème → il tombe net sur la
              carte blanche. `<img>` simple, pas next/image (les jpeg/gif y
              passent mal, et pas de largeur à deviner). */}
          {isLoading && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/cash-cat.jpeg" alt="Chargement…" width={60} height={60} className="mx-auto block" />
          )}

          {/*
            isError et "liste vide" sont deux affirmations distinctes : un échec
            de lecture n'est pas une preuve d'absence de propositions, donc le
            message "aucune proposition" ne doit apparaître QUE si la lecture a
            réellement réussi et n'a rien trouvé.
          */}
          {!isLoading && isError && (
            <RetryAlert message="Impossible de lire les propositions du contrat." onRetry={refetch} />
          )}

          {!isLoading && !isError && proposals.length === 0 && (
            <p className="text-sm text-foreground">Aucune proposition enregistrée pour l&apos;instant.</p>
          )}

          {/*
            La liste reste affichée MÊME en erreur : le hook conserve la dernière
            lecture réussie, la masquer reproduirait exactement l'écran vide que
            l'alerte est censée dénoncer. Donnée possiblement périmée, signalée
            comme telle, vaut mieux qu'un vide mensonger.
          */}
          {!isLoading && (
            <div
              className={
                multiColumn
                  ? "grid grid-cols-1 items-start gap-3 sm:grid-cols-2 xl:grid-cols-3"
                  : "flex flex-col gap-3"
              }
            >
              {proposals.map((proposal) => (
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
                  focused={focusedProposalId === proposal.id}
                  rank={rankById.get(proposal.id)}
                  rankTotal={proposals.length}
                  totalVotes={totalVotes}
                />
              ))}
            </div>
          )}
        </CardContent>
      )}
    </Card>
  )
}

export default ProposalList

