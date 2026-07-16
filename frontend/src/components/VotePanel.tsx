'use client'

import { useState } from "react"
import type { Address } from "viem"
import { Card, CardHeader, CardContent } from "@/components/ui/card"
import { Chevron } from "@/components/VoterList"
import SectionLabel from "@/components/SectionLabel"
import { useVotingWrite } from "@/hooks/useVotingWrite"
import { PALETTE } from "@/lib/palette"

type VotePanelProps = {
  votingAddress: Address
  status: number | undefined
  hasVoted: boolean
  votedProposalId: number | undefined
  // Ids réels des propositions listées (event-DB, GENESIS 0 exclue) : la
  // validation se fait par appartenance, jamais par borne sur la longueur —
  // les ids commencent à 1, une borne `< length` rejetait le dernier id
  // affiché et acceptait GENESIS.
  proposalIds: number[] | undefined
  // Ensemble des propositions votables au tour courant (previousWinningCount,
  // cf. useProposals) : `undefined` au tour 1, aucune restriction. Ce panneau
  // ne liste rien avec, il se contente d'un avis sobre en tour de départage —
  // le filet réel reste le revert NotATiedProposal côté contrat.
  eligibleProposalIds: Set<number> | undefined
  currentRound: number | undefined
  refetch: () => void
  // Mode panneau (colonne du SectionMenu, phase 3) : l'entrée « Voter » du
  // menu nomme déjà la section, l'en-tête de carte disparaît donc — même
  // grammaire que VoterPanel.
  panel?: boolean
}

/**
 * Panneau électeur, symétrique de VoterPanel : le vote redevient un formulaire
 * à SAISIE DU NUMÉRO de proposition (retour arrière sur le bouton "Voter" par
 * carte de ProposalList/ProposalRow, retiré). setVote revert hors phase
 * VotingSessionStarted (status 3) : le panneau ne s'affiche donc que là.
 */
const VotePanel = ({
  votingAddress,
  status,
  hasVoted,
  votedProposalId,
  proposalIds,
  eligibleProposalIds,
  currentRound,
  refetch,
  panel = false,
}: VotePanelProps) => {
  const [idInput, setIdInput] = useState("")
  const { write, isPending } = useVotingWrite(votingAddress, refetch)

  if (status !== 3) return null

  // Validation côté client : l'id saisi doit être un entier PRÉSENT dans la
  // liste des propositions affichées. Le revert reste le filet pour
  // l'inéligibilité au tour de départage (NotATiedProposal).
  const parsedId = idInput.trim() === "" ? undefined : Number(idInput)
  const isValidId =
    parsedId !== undefined &&
    Number.isInteger(parsedId) &&
    proposalIds !== undefined &&
    proposalIds.includes(parsedId)

  const handleVote = () => {
    if (!isValidId) return
    write("setVote", [BigInt(parsedId)])
  }

  const isDeciderRound = status === 3 && currentRound !== undefined && currentRound >= 2

  return (
    <Card>
      {!panel && (
        <CardHeader>
          <SectionLabel>Voter</SectionLabel>
        </CardHeader>
      )}
      <CardContent className="flex flex-col gap-4">
        {hasVoted ? (
          <p className="text-sm text-muted-foreground">
            Vous avez déjà voté pour la proposition <span className="value-kanit">#{votedProposalId}</span>.
          </p>
        ) : (
          <>
            {isDeciderRound && eligibleProposalIds !== undefined && (
              <p className="text-sm text-muted-foreground">
                Tour de départage : seules les propositions à égalité du tour précédent sont
                votables.
              </p>
            )}
            <div className="flex flex-col gap-2">
              {/* Le déclencheur « Voter » + triangle AU-DESSUS du champ (et non à
                  sa droite) : texte Libre Baskerville + triangle couché, pas un
                  bouton plein — même idiome que « Déposer ». */}
              <button
                type="button"
                onClick={handleVote}
                disabled={isPending || !isValidId}
                aria-label="Voter"
                className="flex cursor-pointer items-center gap-2 self-start disabled:cursor-default disabled:opacity-50"
              >
                <span className="font-serif">Voter</span>
                <Chevron open={false} direction="right" />
              </button>
              {/* Même habillage que le textarea de VoterPanel (bordure cyan,
                  classes utilitaires alignées), sans l'auto-grow : un numéro
                  tient sur une ligne fixe. */}
              <input
                type="number"
                inputMode="numeric"
                min={0}
                placeholder="Numéro de la proposition"
                value={idInput}
                onChange={(e) => setIdInput(e.target.value)}
                disabled={isPending}
                style={{ borderColor: PALETTE.cyan }}
                className="w-full rounded-lg border border-input bg-transparent px-4 py-3 text-base leading-relaxed transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
              />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

export default VotePanel
