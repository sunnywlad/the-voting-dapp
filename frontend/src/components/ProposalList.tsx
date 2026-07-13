'use client'

import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import RetryAlert from "@/components/RetryAlert"
import type { Proposal } from "@/hooks/useProposals"
import { useVotingWrite } from "@/hooks/useVotingWrite"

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
}

/**
 * Liste des propositions reconstruite depuis les events ProposalRegistered
 * (useProposals, appelé une fois dans Voting.tsx et passé en props ici pour
 * éviter un double getLogs). Lisible par n'importe qui connecté ou non :
 * ProposalRegistered ne porte aucun modifier, contrairement à l'ancien
 * getOneProposal onlyVoters — l'ancien avis "isReadable: false" n'a donc plus
 * lieu d'être, tout le monde voit toujours la liste.
 *
 * setVote revert hors phase VotingSessionStarted (status 3) : le bouton
 * "Voter" par carte n'apparaît donc que là, en plus de isVoter && !hasVoted.
 *
 * À partir du tour de départage 2 (currentRound >= 2), seules les
 * propositions du Set eligibleProposalIds (calculé par useProposals à partir
 * du previousWinningCount public) peuvent recevoir un vote — setVote revert
 * NotATiedProposal sinon (cf. voting.sol). Le tour 1 n'a aucune restriction :
 * eligibleProposalIds vaut alors undefined.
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
}: ProposalListProps) => {
  const { write, isPending } = useVotingWrite(votingAddress, refetch)
  const isTieBreakRound = status === 3 && currentRound !== undefined && currentRound >= 2

  return (
    <Card>
      <CardHeader>
        <CardTitle>Propositions</CardTitle>
        <CardDescription>Reconstruites depuis les events du contrat</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {isTieBreakRound && (
          <Alert>
            <AlertDescription>
              Tour de départage {currentRound}/3 : seules les propositions à égalité du tour
              précédent sont votables.
            </AlertDescription>
          </Alert>
        )}

        {isLoading && <p className="text-sm text-muted-foreground">Lecture des propositions...</p>}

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
          <p className="text-sm text-muted-foreground">Aucune proposition enregistrée pour l&apos;instant.</p>
        )}

        {/*
          La liste reste affichée MÊME en erreur : le hook conserve la dernière
          lecture réussie, la masquer reproduirait exactement l'écran vide que
          l'alerte est censée dénoncer. Donnée possiblement périmée, signalée
          comme telle, vaut mieux qu'un vide mensonger.
        */}
        {!isLoading &&
          proposals.map((proposal) => {
            const hasVotedForThis = hasVoted && votedProposalId === proposal.id
            const isEligibleThisRound = eligibleProposalIds === undefined || eligibleProposalIds.has(proposal.id)
            return (
              <div
                key={proposal.id}
                className="flex items-center justify-between gap-2 rounded-lg border p-3"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">#{proposal.id}</Badge>
                    {hasVotedForThis && <Badge variant="secondary">Votée</Badge>}
                  </div>
                  <p className="text-sm">{proposal.description}</p>
                </div>
                {isVoter && !hasVoted && status === 3 && isEligibleThisRound && (
                  <Button size="sm" onClick={() => write("setVote", [BigInt(proposal.id)])} disabled={isPending}>
                    Voter
                  </Button>
                )}
              </div>
            )
          })}
      </CardContent>
    </Card>
  )
}

export default ProposalList
