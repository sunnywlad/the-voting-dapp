'use client'

import { useState } from "react"
import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Chevron } from "@/components/VoterList"
import { useVotingWrite } from "@/hooks/useVotingWrite"

const MAX_REQUEST_MESSAGE_LENGTH = 140

type RequestRegistrationProps = {
  votingAddress: Address
  status: number | undefined
  hasRequested: boolean
  refetch: () => void
  // Mode panneau (colonne du SectionMenu, phase 0, connecté ni owner ni
  // électeur) : l'entrée « Demander » du menu nomme déjà la section,
  // l'en-tête de carte disparaît donc — même grammaire que AddVoter.
  panel?: boolean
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
const RequestRegistration = ({
  votingAddress,
  status,
  hasRequested,
  refetch,
  panel = false,
}: RequestRegistrationProps) => {
  const [message, setMessage] = useState("")
  const { write, isPending } = useVotingWrite(votingAddress, () => {
    setMessage("")
    refetch()
  })

  if (status !== 0) return null

  if (hasRequested) {
    return (
      <Card>
        {!panel && (
          <CardHeader>
            <CardTitle>Demande envoyée</CardTitle>
          </CardHeader>
        )}
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Votre demande d&apos;enregistrement a été transmise au propriétaire du vote.
          </p>
        </CardContent>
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
      {!panel && (
        <CardHeader>
          <CardTitle>Demander à être électeur</CardTitle>
          <CardDescription>Un message optionnel à l&apos;attention du propriétaire</CardDescription>
        </CardHeader>
      )}
      <CardContent className="flex flex-col gap-2">
        {/* En mode panneau, l'entrée « Demander » du menu nomme déjà la
            section : la précision sur le message facultatif redevient un
            simple paragraphe de corps, à la place de la CardDescription
            retirée avec l'en-tête. */}
        {panel && (
          <p className="text-sm text-muted-foreground">
            Un message optionnel à l&apos;attention du propriétaire.
          </p>
        )}
        {/* Le déclencheur « Demander » + triangle AU-DESSUS du champ, même
            idiome de saisie que Voter/Ajouter — jamais un bouton plein. */}
        <button
          type="button"
          onClick={handleRequest}
          disabled={isPending || !isValid}
          className="flex cursor-pointer items-center gap-2 self-start disabled:cursor-default disabled:opacity-50"
        >
          <span className="font-serif">Demander</span>
          <Chevron open={false} direction="right" />
        </button>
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
      </CardContent>
    </Card>
  )
}

export default RequestRegistration
