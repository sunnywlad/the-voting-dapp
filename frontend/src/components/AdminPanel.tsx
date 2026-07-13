'use client'

import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useVotingWrite } from "@/hooks/useVotingWrite"
import type { Proposal } from "@/hooks/useProposals"

type AdminPanelProps = {
  votingAddress: Address
  status: number | undefined
  awaitingOwnerTieBreak: boolean
  tiedLeaderIds: Set<number>
  proposals: Proposal[]
  refetch: () => void
}

// Une seule transition légale par phase (0 à 4) : le contrat revert toute
// autre transition ("Registering proposals cant be started now", etc.), donc
// autant n'afficher que celle qui peut réellement passer. La phase 5
// (VotesTallied) n'a plus de transition : aucune entrée, le panneau
// disparaît entièrement (cf. return null plus bas).
const PHASE_ACTIONS: Record<number, { label: string; fn: "startProposalsRegistering" | "endProposalsRegistering" | "startVotingSession" | "endVotingSession" | "tallyVotes" }> = {
  0: { label: "Démarrer l'enregistrement des propositions", fn: "startProposalsRegistering" },
  1: { label: "Clore l'enregistrement des propositions", fn: "endProposalsRegistering" },
  2: { label: "Démarrer la session de vote", fn: "startVotingSession" },
  3: { label: "Clore la session de vote", fn: "endVotingSession" },
  4: { label: "Comptabiliser les votes", fn: "tallyVotes" },
}

/**
 * Panneau owner : une seule transition de phase à la fois, celle que la
 * phase courante autorise (cf. PHASE_ACTIONS et voting.sol). Plus de bouton
 * du tout hors phase 0-4 (VotesTallied n'a pas de transition), pas de
 * fantôme désactivé.
 *
 * Phase 4 (VotingSessionEnded) se scinde en deux : tant que
 * awaitingOwnerTieBreak est false, tallyVotes suit le chemin normal
 * (PHASE_ACTIONS[4]) — il peut aussi bien conclure que rouvrir un tour de
 * départage, cf. tallyVotes côté contrat. Si le tour MAX_ROUNDS est resté à
 * égalité, tallyVotes lève TieBreakPendingOwnerResolution et le vrai bouton
 * à proposer devient resolveTie, un par proposition à égalité
 * (tiedLeaderIds, calculé par useProposals à partir du winningCount public).
 */
const AdminPanel = ({ votingAddress, status, awaitingOwnerTieBreak, tiedLeaderIds, proposals, refetch }: AdminPanelProps) => {
  const { write, isPending } = useVotingWrite(votingAddress, refetch)

  if (status === undefined) return null

  if (status === 4 && awaitingOwnerTieBreak) {
    const tiedProposals = proposals.filter((p) => tiedLeaderIds.has(p.id))
    return (
      <Card>
        <CardHeader>
          <CardTitle>Départage</CardTitle>
          <CardDescription>
            Tous les tours de départage sont épuisés, à vous de choisir le vainqueur.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {tiedProposals.map((proposal) => (
            <Button
              key={proposal.id}
              variant="outline"
              onClick={() => write("resolveTie", [BigInt(proposal.id)])}
              disabled={isPending}
            >
              #{proposal.id} — {proposal.description}
            </Button>
          ))}
        </CardContent>
      </Card>
    )
  }

  const action = PHASE_ACTIONS[status]
  if (!action) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Gestion des phases</CardTitle>
        <CardDescription>Réservé au propriétaire du contrat</CardDescription>
      </CardHeader>
      <CardContent>
        <Button onClick={() => write(action.fn)} disabled={isPending}>
          {action.label}
        </Button>
      </CardContent>
    </Card>
  )
}

export default AdminPanel
