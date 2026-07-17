'use client'

import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Chevron } from "@/components/VoterList"
import RetryAlert from "@/components/RetryAlert"
import { useVotingWrite } from "@/hooks/useVotingWrite"
import type { RegistrationRequest } from "@/hooks/useRegistrationRequests"
import { shortAddress } from "@/lib/utils"

type RegistrationRequestsProps = {
  votingAddress: Address
  status: number | undefined
  // Déjà nettes des électeurs enregistrés : le retranchement (une demande
  // jamais "consommée" par addVoter reste dans les logs, cf. le contrat) vit
  // désormais dans Voting.tsx (useMemo `pendingRequests`), calculé une seule
  // fois plutôt que dans chaque composant qui en a besoin.
  pending: RegistrationRequest[]
  isError: boolean
  refetch: () => void
  // cf. AddVoter : notifie Voting AVANT l'envoi, pour peupler `inFlight`.
  onSubmitted?: (address: Address) => void
  // Mode panneau (colonne du SectionMenu, phase 0, owner) : l'entrée «
  // Demandes » du menu nomme déjà la section, l'en-tête de carte disparaît
  // donc — même grammaire que AddVoter/VoterList.
  panel?: boolean
}

/**
 * Panneau owner : demandes d'enregistrement en attente. `pending` arrive déjà
 * nette des adresses déjà enregistrées (retranchement fait une fois par
 * Voting.tsx, cf. son commentaire sur `pendingRequests`) : ce composant ne
 * fait plus que l'afficher.
 */
const RegistrationRequests = ({
  votingAddress,
  status,
  pending,
  isError,
  refetch,
  onSubmitted,
  panel = false,
}: RegistrationRequestsProps) => {
  const { write, isPending } = useVotingWrite(votingAddress, refetch)

  if (status !== 0) return null

  return (
    <Card>
      {!panel && (
        <CardHeader>
          <CardTitle>Demandes d&apos;enregistrement</CardTitle>
        </CardHeader>
      )}
      <CardContent className="flex flex-col gap-2">
        {/*
          isError et "liste vide" sont deux affirmations distinctes : un échec
          de lecture n'est pas une preuve d'absence de demandes, donc le
          message "aucune demande" ne doit apparaître QUE si la lecture a
          réellement réussi et n'a rien trouvé.
        */}
        {isError && (
          <RetryAlert
            message="Impossible de lire les demandes d'enregistrement du contrat."
            onRetry={refetch}
          />
        )}
        {!isError && pending.length === 0 && (
          <p className="text-sm text-foreground">Aucune demande en attente.</p>
        )}
        {/*
          La liste reste affichée MÊME en erreur : le hook conserve la dernière
          lecture réussie, la masquer reproduirait exactement l'écran vide que
          l'alerte est censée dénoncer.
        */}
        {pending.map((request) => (
          <div
            key={request.requester}
            className="flex items-center justify-between gap-2 rounded-lg border p-3"
          >
            <div className="flex flex-col gap-1">
              <span className="text-sm font-mono">{shortAddress(request.requester)}</span>
              {request.message && (
                <p className="text-sm text-foreground">{request.message}</p>
              )}
            </div>
            {/* Même idiome de saisie que AddVoter/VotePanel : texte Libre
                Baskerville + triangle couché APRÈS le texte, jamais un bouton
                plein. */}
            <button
              type="button"
              onClick={() => {
                onSubmitted?.(request.requester)
                write("addVoter", [request.requester])
              }}
              disabled={isPending}
              className="flex cursor-pointer items-center gap-2 disabled:cursor-default disabled:opacity-50"
            >
              <span className="font-serif">Ajouter</span>
              <Chevron open={false} direction="right" />
            </button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export default RegistrationRequests
