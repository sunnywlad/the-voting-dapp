'use client'

import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import RetryAlert from "@/components/RetryAlert"
import { useVotingWrite } from "@/hooks/useVotingWrite"
import type { RegistrationRequest } from "@/hooks/useRegistrationRequests"
import { shortAddress } from "@/lib/utils"

type RegistrationRequestsProps = {
  votingAddress: Address
  status: number | undefined
  requests: RegistrationRequest[]
  isError: boolean
  registeredVoters: Address[]
  refetch: () => void
  // cf. AddVoter : notifie Voting AVANT l'envoi, pour peupler `inFlight`.
  onSubmitted?: (address: Address) => void
}

/**
 * Panneau owner : demandes d'enregistrement en attente. La liste brute de
 * useRegistrationRequests contient TOUTES les demandes jamais émises,
 * y compris celles déjà approuvées (RegistrationRequested n'est jamais
 * "consommé" par addVoter, cf. son natspec côté contrat) : on retranche donc
 * ici les adresses déjà présentes dans useVoters pour ne proposer "Ajouter"
 * que sur ce qui reste réellement en attente.
 */
const RegistrationRequests = ({
  votingAddress,
  status,
  requests,
  isError,
  registeredVoters,
  refetch,
  onSubmitted,
}: RegistrationRequestsProps) => {
  const { write, isPending } = useVotingWrite(votingAddress, refetch)

  if (status !== 0) return null

  const registered = new Set(registeredVoters.map((v) => v.toLowerCase()))
  const pending = requests.filter((r) => !registered.has(r.requester.toLowerCase()))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Demandes d&apos;enregistrement</CardTitle>
      </CardHeader>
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
          <p className="text-sm text-muted-foreground">Aucune demande en attente.</p>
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
                <p className="text-sm text-muted-foreground">{request.message}</p>
              )}
            </div>
            <Button
              size="sm"
              onClick={() => {
                onSubmitted?.(request.requester)
                write("addVoter", [request.requester])
              }}
              disabled={isPending}
            >
              Ajouter
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export default RegistrationRequests
