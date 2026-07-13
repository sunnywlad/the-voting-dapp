'use client'

import { useState } from "react"
import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { useVotingWrite } from "@/hooks/useVotingWrite"

const MAX_REQUEST_MESSAGE_LENGTH = 140

type RequestRegistrationProps = {
  votingAddress: Address
  status: number | undefined
  hasRequested: boolean
  refetch: () => void
}

/**
 * Carte visiteur : demander à être électeur. Affichée uniquement à un
 * connecté qui n'est ni owner ni déjà électeur (cf. Voting.tsx), et
 * seulement en phase RegisteringVoters (status 0), seule phase où
 * requestRegistration n'est pas hors service côté contrat.
 *
 * `hasRequested` vient de useRegistrationRequests : requestRegistration ne
 * modifie aucun état lisible via getVoter (onlyVoters, fermé à un simple
 * demandeur), donc "ai-je déjà demandé ?" est dérivé des logs
 * RegistrationRequested filtrés sur l'adresse connectée, pas d'une lecture
 * de storage.
 */
const RequestRegistration = ({ votingAddress, status, hasRequested, refetch }: RequestRegistrationProps) => {
  const [message, setMessage] = useState("")
  const { write, isPending } = useVotingWrite(votingAddress, () => {
    setMessage("")
    refetch()
  })

  if (status !== 0) return null

  if (hasRequested) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Demande envoyée</CardTitle>
          <CardDescription>
            Votre demande d&apos;enregistrement a été transmise au propriétaire du vote.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const messageBytes = new TextEncoder().encode(message).length
  const isValid = messageBytes <= MAX_REQUEST_MESSAGE_LENGTH

  const handleRequest = () => {
    if (!isValid) return
    write("requestRegistration", [message])
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Demander à être électeur</CardTitle>
        <CardDescription>Un message optionnel à l&apos;attention du propriétaire</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Input
          placeholder="Message (facultatif)"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          disabled={isPending}
          aria-invalid={!isValid}
        />
        <p className="text-xs text-muted-foreground">
          {messageBytes} / {MAX_REQUEST_MESSAGE_LENGTH}
        </p>
        <Button onClick={handleRequest} disabled={isPending || !isValid}>
          Demander à être électeur
        </Button>
      </CardContent>
    </Card>
  )
}

export default RequestRegistration
