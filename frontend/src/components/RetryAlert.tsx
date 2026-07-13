'use client'

import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"

type RetryAlertProps = {
  message: string
  onRetry: () => void
}

/**
 * Alerte destructive "lecture échouée" + bouton "Réessayer", factorisée
 * depuis Home/ProposalList/VoterList/RegistrationRequests : les quatre
 * affichaient la même structure (Alert destructive + AlertDescription +
 * AlertAction), seul le message changeait. Le commentaire qui distingue
 * isError d'une liste vide reste au niveau de chaque appelant : c'est lui qui
 * explique le conditionnel d'affichage, pas cette alerte.
 */
const RetryAlert = ({ message, onRetry }: RetryAlertProps) => (
  <Alert variant="destructive">
    <AlertDescription>{message}</AlertDescription>
    <AlertAction>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Réessayer
      </Button>
    </AlertAction>
  </Alert>
)

export default RetryAlert
