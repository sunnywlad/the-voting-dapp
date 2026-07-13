'use client'

import { useState } from "react"
import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { useVotingWrite } from "@/hooks/useVotingWrite"

type VoterPanelProps = {
  votingAddress: Address
  status: number | undefined
  hasVoted: boolean
  votedProposalId: number | undefined
  proposalsCount: number | undefined
  refetch: () => void
}

// Miroir de MAX_PROPOSALS_PER_VOTER côté contrat (cf. voting.sol) : plafond
// PAR électeur, pas global.
const MAX_PROPOSALS_PER_VOTER = 3

/**
 * Panneau électeur : proposer une description. Voter se fait désormais
 * depuis ProposalList (Étape 7), en choisissant dans la liste des
 * propositions reconstruite depuis les events ProposalRegistered — Wladimir
 * ne voulait pas d'un id tapé à l'aveugle, donc plus de formulaire setVote
 * ici. addProposal revert hors phase ProposalsRegistrationStarted (status 1) :
 * le panneau ne s'affiche donc que là (cf. rapport Étape 8).
 */
const VoterPanel = ({ votingAddress, status, hasVoted, votedProposalId, proposalsCount, refetch }: VoterPanelProps) => {
  const [description, setDescription] = useState("")
  const { write, isPending } = useVotingWrite(votingAddress, () => {
    setDescription("")
    refetch()
  })

  if (status !== 1) return null

  // Le contrat exige une description non vide (revert sinon) : on le
  // reflète côté client, le toast de revert reste le filet de sécurité.
  const isDescriptionValid = description.trim().length > 0
  const isAtQuota = (proposalsCount ?? 0) >= MAX_PROPOSALS_PER_VOTER

  const handleAddProposal = () => {
    if (!isDescriptionValid || isAtQuota) return
    write("addProposal", [description])
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Espace électeur</CardTitle>
        <CardDescription>Réservé aux électeurs enregistrés</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Input
            placeholder="Description de la proposition"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={isPending}
          />
          <Button onClick={handleAddProposal} disabled={isPending || !isDescriptionValid || isAtQuota}>
            Proposer
          </Button>
        </div>

        <p className="text-sm text-muted-foreground">
          Propositions déposées : {proposalsCount ?? 0} / {MAX_PROPOSALS_PER_VOTER}
          {isAtQuota && " · plafond atteint"}
        </p>

        {hasVoted && (
          <p className="text-sm text-muted-foreground">
            Vous avez déjà voté pour la proposition #{votedProposalId}.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export default VoterPanel
