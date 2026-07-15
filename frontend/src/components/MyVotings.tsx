'use client'

import type { Address } from "viem"
import RetryAlert from "@/components/RetryAlert"
import VotingRow from "@/components/VotingRow"
import type { MyVoting } from "@/hooks/useMyVotings"

type MyVotingsProps = {
  myVotings: MyVoting[]
  isLoading: boolean
  isError: boolean
  refetch: () => void
  // Compte connecté : transmis à chaque ligne pour marquer « vous » à côté du
  // propriétaire quand c'est lui.
  account?: Address
}

/**
 * « Mes votes » : tous les votes où l'adresse connectée tient un rôle (créateur
 * / électeur / demandeur d'inscription, cumulables), reconstruits par
 * useMyVotings depuis trois scans d'events déjà criblés isFromFactory (cf.
 * docstring du hook — aucun contrat étranger ne peut apparaître ici).
 *
 * Plus de carte shadcn ici : posé sous le bandeau de la page d'accueil comme une
 * simple colonne de lignes (VotingRow), le nom de la vue étant déjà porté par
 * l'entrée « Mes votes » du bandeau. Chaque ligne rend ses rôles en Kanit.
 */
const MyVotings = ({ myVotings, isLoading, isError, refetch, account }: MyVotingsProps) => (
  <div className="flex flex-col gap-1">
    {isLoading && <p className="text-sm text-muted-foreground">Lecture de vos votes…</p>}
    {!isLoading && isError && (
      <RetryAlert message="Impossible de lire vos votes." onRetry={refetch} />
    )}
    {!isLoading && !isError && myVotings.length === 0 && (
      <p className="text-sm text-muted-foreground">Vous n&apos;êtes encore lié à aucun vote.</p>
    )}
    {!isLoading &&
      myVotings.map((voting) => (
        <VotingRow
          key={voting.address}
          address={voting.address}
          subject={voting.subject}
          owner={voting.owner}
          account={account}
          roles={voting.roles}
        />
      ))}
  </div>
)

export default MyVotings
