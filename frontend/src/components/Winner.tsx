'use client'

import { useReadContract } from "wagmi"
import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { contractAbi } from "@/constants"
import type { Proposal } from "@/hooks/useProposals"

type WinnerProps = {
  votingAddress: Address
  proposals: Proposal[]
}

/**
 * Écran final (status 5, VotesTallied), visible par TOUT connecté, électeur
 * ou non — c'est justement ce que permet la base de données d'events de
 * useProposals : plus de getOneProposal onlyVoters à contourner. winningId
 * et winningCount sont deux variables d'état publiques sans modifier.
 *
 * Cas GENESIS : winningProposalID vaut 0 par défaut quand un tour se
 * termine sans le moindre vote (cf. tallyVotes côté contrat, natspec de la
 * branche tiedLeadersCount <= 1). GENESIS n'émet jamais ProposalRegistered,
 * donc elle n'existe pas dans `proposals` : ce cas se traduit ici par un
 * message sobre plutôt que par une recherche de description qui échouerait.
 */
const Winner = ({ votingAddress, proposals }: WinnerProps) => {
  const winningIdQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "winningProposalID",
  })

  const winningCountQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "winningCount",
  })

  const winningId = winningIdQuery.data
  const winningProposal = winningId !== undefined ? proposals.find((p) => p.id === Number(winningId)) : undefined

  return (
    <Card className="w-full border-2 border-primary">
      <CardHeader>
        <CardTitle>Résultat du vote</CardTitle>
        <CardDescription>Les votes ont été comptabilisés</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {winningIdQuery.isLoading && (
          <p className="text-sm text-muted-foreground">Lecture du résultat...</p>
        )}

        {!winningIdQuery.isLoading && winningId !== undefined && winningProposal && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Badge>Proposition gagnante</Badge>
              <span className="text-lg font-semibold">#{winningProposal.id}</span>
            </div>
            <p className="text-sm">{winningProposal.description}</p>
            {winningCountQuery.data !== undefined && (
              <p className="text-sm text-muted-foreground">{winningCountQuery.data.toString()} vote(s)</p>
            )}
          </div>
        )}

        {!winningIdQuery.isLoading && winningId !== undefined && !winningProposal && (
          <p className="text-sm text-muted-foreground">
            Aucun vote n&apos;a été exprimé : la proposition GENESIS l&apos;emporte par défaut.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export default Winner
