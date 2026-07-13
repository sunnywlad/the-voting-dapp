'use client'

import { useEffect } from "react"
import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import type { Proposal } from "@/hooks/useProposals"
import { shortAddress } from "@/lib/utils"

type VoteDashboardProps = {
  status: number
  proposals: Proposal[]
  currentRoundTotalVotes: number
  voters: Address[]
  refetchProposals: () => void
  refetchVoters: () => void
}

// Intervalle de rafraîchissement du dashboard, en millisecondes. Scope
// strictement local à ce composant : aucun autre hook de la page ne poll,
// conformément au pattern refetch-sur-écriture déjà en place ailleurs
// (cf. Voting.tsx/refetchAll) — ici on ajoute juste un déclencheur temporel
// supplémentaire, pas un remplacement du pattern existant.
const POLL_INTERVAL_MS = 10_000

type BarProps = {
  percent: number
}

// Barre track + fill (div plate + tailwind, cf. docstring de VoteDashboard) :
// dupliquée trois fois ci-dessous avec seule la largeur qui varie
// (participation, votes par proposition, propositions par électeur).
// Purement locale à ce composant, donc pas de fichier dédié : aucune autre
// page n'en a l'usage.
const Bar = ({ percent }: BarProps) => (
  <div className="h-2 w-full rounded-full bg-muted">
    <div className="h-2 rounded-full bg-primary" style={{ width: `${percent}%` }} />
  </div>
)

/**
 * Tableau de bord live d'un vote en cours, monté par Voting.tsx pour tout
 * connecté à partir de la phase 1 (Voting.tsx se charge de ce gate côté
 * appelant). Trois sections, chacune reconstruite depuis des données que les
 * hooks event-database exposent déjà (useProposals/useVoters) : aucune
 * nouvelle lecture RPC n'est introduite ici, seul un setInterval qui rejoue
 * les refetch déjà existants pour simuler du live sans watch/useWatchContractEvent
 * (cf. consigne : pas d'abonnement events, juste un polling scoped ici).
 *
 * Barres en div plates + tailwind (pas de composant Progress shadcn, aucun
 * ajout de dépendance n'est autorisé) : une passe de design viendra plus
 * tard, l'objectif ici est la donnée correcte, pas l'esthétique.
 */
const VoteDashboard = ({
  status,
  proposals,
  currentRoundTotalVotes,
  voters,
  refetchProposals,
  refetchVoters,
}: VoteDashboardProps) => {
  useEffect(() => {
    const id = setInterval(() => {
      refetchProposals()
      refetchVoters()
    }, POLL_INTERVAL_MS)
    return () => clearInterval(id)
  }, [refetchProposals, refetchVoters])

  // Dédoublonnage par adresse : useVoters reconstruit sa liste depuis les
  // logs VoterRegistered, un seul log par adresse en théorie (addVoter revert
  // si déjà électeur côté contrat), mais un Set coûte rien et protège contre
  // toute régression silencieuse de ce côté-là.
  const registeredVotersCount = new Set(voters.map((v) => v.toLowerCase())).size

  // Participation : n'a de sens qu'une fois la session de vote ouverte
  // (status >= 3, VotingSessionStarted) — avant, currentRoundTotalVotes vaut
  // structurellement 0 (aucun Voted n'a pu être émis), l'afficher plus tôt
  // serait un 0% trompeur plutôt qu'une absence de donnée.
  const showParticipation = status >= 3
  const participationRate =
    registeredVotersCount > 0
      ? Math.round((currentRoundTotalVotes / registeredVotersCount) * 100)
      : 0

  // Votes par proposition / propositions par électeur : n'ont de sens que
  // s'il existe au moins une proposition enregistrée (GENESIS, id 0, n'en
  // fait jamais partie, cf. useProposals).
  const hasProposals = proposals.length > 0
  const maxVoteCount = Math.max(1, ...proposals.map((p) => p.currentRoundVoteCount))

  const proposalsByProposer = new Map<string, number>()
  for (const p of proposals) {
    const key = p.proposer.toLowerCase()
    proposalsByProposer.set(key, (proposalsByProposer.get(key) ?? 0) + 1)
  }
  const proposerEntries = Array.from(proposalsByProposer.entries()).sort((a, b) => b[1] - a[1])
  const maxProposerCount = Math.max(1, ...proposerEntries.map(([, count]) => count))

  if (!showParticipation && !hasProposals) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tableau de bord</CardTitle>
        <CardDescription>Mis à jour automatiquement toutes les 10 secondes</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {showParticipation && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Taux de participation (tour en cours)</span>
              <Badge variant="secondary">
                {currentRoundTotalVotes} / {registeredVotersCount}
              </Badge>
            </div>
            <Bar percent={Math.min(100, participationRate)} />
          </div>
        )}

        {hasProposals && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Votes par proposition (tour en cours)</span>
            {proposals.map((p) => (
              <div key={p.id} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    #{p.id} — {p.description}
                  </span>
                  <span>{p.currentRoundVoteCount}</span>
                </div>
                <Bar percent={(p.currentRoundVoteCount / maxVoteCount) * 100} />
              </div>
            ))}
          </div>
        )}

        {hasProposals && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Propositions par électeur</span>
            {proposerEntries.map(([proposer, count]) => (
              <div key={proposer} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <Badge variant="outline">{shortAddress(proposer)}</Badge>
                  <span>{count}</span>
                </div>
                <Bar percent={(count / maxProposerCount) * 100} />
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export default VoteDashboard
