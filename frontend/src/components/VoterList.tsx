'use client'

import { useState } from "react"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import type { Address } from "viem"
import RetryAlert from "@/components/RetryAlert"
import { useVoterDetails } from "@/hooks/useVoterDetails"
import { shortAddress } from "@/lib/utils"

// Miroir de la constante MAX_PROPOSALS_PER_VOTER du contrat (voting.sol) :
// pas de hook dédié pour une seule constante immuable, donc dupliquée ici
// plutôt que d'ajouter un appel réseau pour une valeur qui ne change jamais.
const MAX_PROPOSALS_PER_VOTER = 3

type VoterListProps = {
  votingAddress: Address
  currentRound: number | undefined
  voters: Address[]
  isLoading: boolean
  isError: boolean
  refetch: () => void
}

type VoterRowProps = {
  votingAddress: Address
  currentRound: number | undefined
  voter: Address
  isSelected: boolean
  onToggle: () => void
}

/**
 * Une ligne d'électeur, dépliable au clic pour afficher son détail lu via
 * getVoter (useVoterDetails). Le hook n'est appelé qu'ici, une fois par
 * ligne dépliée, jamais pour l'ensemble de la liste : pas de N appels
 * simultanés au montage.
 */
const VoterRow = ({ votingAddress, currentRound, voter, isSelected, onToggle }: VoterRowProps) => {
  const { details, isReadable, isDenied, isLoading } = useVoterDetails(
    votingAddress,
    isSelected ? voter : undefined
  )

  // Sémantique du vote : hasVoted (dérivé par le contrat du tour courant)
  // prime toujours. votedProposalId n'est JAMAIS réinitialisé entre les
  // tours de départage, donc à partir du tour 2 un id non nul avec
  // hasVoted === false signale un vote du tour PRÉCÉDENT, resté en storage
  // par conception (cf. natspec de Voter dans voting.sol) : on l'affiche
  // comme tel plutôt que de le cacher.
  // Ambiguïté résiduelle acceptée : un électeur qui n'a jamais voté lit
  // aussi votedProposalId === 0. GENESIS (id 0) n'a pas de bouton de vote
  // dans l'UI, donc un vrai vote pour l'id 0 ne peut pas survenir : ce cas
  // est donc sans ambiguïté en pratique.
  const voteStateLabel = (() => {
    if (!details) return undefined
    if (details.hasVoted) return `A voté pour la proposition #${details.votedProposalId}`
    if (currentRound !== undefined && currentRound >= 2 && details.votedProposalId !== 0) {
      return `A voté pour la proposition #${details.votedProposalId} au tour précédent`
    }
    return "N'a pas voté"
  })()

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <Badge variant="outline">{shortAddress(voter)}</Badge>
        <span className="text-xs text-muted-foreground">
          {isSelected ? "Masquer" : "Voir le détail"}
        </span>
      </button>
      {isSelected && (
        <div className="text-sm">
          {isLoading && <p className="text-muted-foreground">Lecture du détail...</p>}
          {isDenied && (
            <Alert>
              <AlertDescription>
                Seuls les électeurs peuvent consulter le détail d&apos;un électeur.
              </AlertDescription>
            </Alert>
          )}
          {!isLoading && isReadable && details && (
            <div className="flex flex-col gap-1 text-muted-foreground">
              <span>Enregistré : {details.isRegistered ? "oui" : "non"}</span>
              <span>
                Propositions déposées : {details.proposalsCount} / {MAX_PROPOSALS_PER_VOTER}
              </span>
              <span>{voteStateLabel}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Liste des électeurs enregistrés (events VoterRegistered), visible par
 * n'importe quel connecté : getLogs ne porte pas onlyVoters, pas de piège de
 * lecture pour la liste elle-même. Chaque ligne est cliquable et déplie le
 * détail de CET électeur via getVoter, qui lui porte onlyVoters (voir
 * useVoterDetails) : un visiteur connecté non électeur peut donc voir la
 * liste mais pas déplier le détail, l'avis sobre le lui indique.
 */
const VoterList = ({ votingAddress, currentRound, voters, isLoading, isError, refetch }: VoterListProps) => {
  const [selected, setSelected] = useState<Address | undefined>(undefined)

  const toggle = (voter: Address) => {
    setSelected((current) => (current === voter ? undefined : voter))
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Électeurs enregistrés</CardTitle>
        <CardDescription>Reconstruits depuis les events du contrat</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {isLoading && <p className="text-sm text-muted-foreground">Lecture des électeurs...</p>}
        {/*
          isError et "liste vide" sont deux affirmations distinctes : un échec
          de lecture n'est pas une preuve d'absence d'électeurs, donc le
          message "aucun électeur" ne doit apparaître QUE si la lecture a
          réellement réussi et n'a rien trouvé.
        */}
        {!isLoading && isError && (
          <RetryAlert message="Impossible de lire les électeurs du contrat." onRetry={refetch} />
        )}
        {!isLoading && !isError && voters.length === 0 && (
          <p className="text-sm text-muted-foreground">Aucun électeur enregistré pour l&apos;instant.</p>
        )}
        {/*
          La liste reste affichée MÊME en erreur : le hook conserve la dernière
          lecture réussie, la masquer reproduirait exactement l'écran vide que
          l'alerte est censée dénoncer. Donnée possiblement périmée, signalée
          comme telle, vaut mieux qu'un vide mensonger.
        */}
        {!isLoading &&
          voters.map((voter) => (
            <VoterRow
              key={voter}
              votingAddress={votingAddress}
              currentRound={currentRound}
              voter={voter}
              isSelected={selected === voter}
              onToggle={() => toggle(voter)}
            />
          ))}
      </CardContent>
    </Card>
  )
}

export default VoterList
