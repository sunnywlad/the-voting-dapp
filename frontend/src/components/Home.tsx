'use client'

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAccount } from "wagmi"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import RetryAlert from "@/components/RetryAlert"
import { useVotings } from "@/hooks/useVotings"
import { useCreateVoting } from "@/hooks/useCreateVoting"
import { WORKFLOW_STATUS_LABELS } from "@/hooks/useVotingRole"
import { shortAddress, subjectLabel } from "@/lib/utils"

/**
 * Page d'accueil : liste de tous les votes créés via VotingFactory (Étape
 * clone-factory), triés votes en cours d'abord (useVotings). Tout connecté
 * peut créer un nouveau vote (createVoting est permissionless côté contrat,
 * cf. VotingFactory.sol) ; le clone créé devient sien (owner = msg.sender),
 * on y redirige aussitôt le reçu confirmé.
 */
const Home = () => {
  const { isConnected } = useAccount()
  const router = useRouter()
  const { votings, isLoading, isError, refetch } = useVotings()
  const [subject, setSubject] = useState("")
  const { createVoting, isPending } = useCreateVoting((votingAddress) => {
    setSubject("")
    refetch()
    router.push(`/vote/${votingAddress}`)
  })

  // Sans portefeuille, seuls les votes dépouillés sont listés : le résultat
  // est public par principe, le déroulé d'un vote en cours ne l'est pas. Le
  // filtrage est purement visuel (les logs restent lisibles par quiconque
  // interroge la chaîne), il traduit une règle d'affichage, pas une sécurité.
  const visibleVotings = isConnected ? votings : votings.filter((v) => v.status === 5)

  return (
    <main className="mx-auto mt-16 max-w-md">
      <Card>
        <CardHeader>
          <CardTitle>Votes</CardTitle>
          <CardDescription>
            {isConnected
              ? "Tous les votes créés sur la plateforme"
              : "Les votes dépouillés, dont le résultat est consultable sans portefeuille"}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {isConnected && (
            <div className="flex items-center gap-2">
              {/* Intitulé facultatif, 140 octets max côté contrat (SubjectTooLong) :
                  maxLength ici est un confort d'UI, pas une garantie d'octets pour
                  des caractères multi-octets, mais suffisant tant que le contrat
                  reste seul juge final. Champ vide accepté, aucune erreur affichée. */}
              <Input
                placeholder="Intitulé du vote (facultatif)"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={140}
                disabled={isPending}
              />
              <Button onClick={() => createVoting(subject)} disabled={isPending}>
                Créer un vote
              </Button>
            </div>
          )}

          {isLoading && <p className="text-sm text-muted-foreground">Lecture des votes...</p>}
          {/*
            isError et "liste vide" sont deux affirmations distinctes : un
            échec de lecture n'est pas une preuve d'absence de votes, donc le
            message "aucun vote créé" ne doit apparaître QUE si la lecture a
            réellement réussi et n'a rien trouvé.
          */}
          {!isLoading && isError && (
            <RetryAlert
              message="Impossible de lire les votes créés sur la plateforme."
              onRetry={refetch}
            />
          )}
          {!isLoading && !isError && visibleVotings.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {isConnected
                ? "Aucun vote créé pour l'instant."
                : "Aucun vote dépouillé pour l'instant. Connectez votre portefeuille pour voir les votes en cours."}
            </p>
          )}
          {/*
            La liste reste affichée MÊME en erreur : le hook conserve la
            dernière lecture réussie, la masquer reproduirait exactement l'écran
            vide que l'alerte est censée dénoncer.
          */}
          {!isLoading &&
            visibleVotings.map((voting) => (
              <Link
                key={voting.address}
                href={`/vote/${voting.address}`}
                className="flex items-center justify-between gap-2 rounded-lg border p-3 hover:bg-accent"
              >
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-medium">{subjectLabel(voting.subject)}</span>
                  <Badge variant="outline">{shortAddress(voting.address)}</Badge>
                  <span className="text-xs text-muted-foreground">
                    Propriétaire : {shortAddress(voting.owner)}
                  </span>
                </div>
                <Badge variant={voting.status === 5 ? "outline" : "secondary"}>
                  {voting.status !== undefined ? WORKFLOW_STATUS_LABELS[voting.status] : "?"}
                </Badge>
              </Link>
            ))}
        </CardContent>
      </Card>
    </main>
  )
}

export default Home
