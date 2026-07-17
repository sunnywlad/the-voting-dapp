'use client'

import { Card, CardHeader, CardTitle } from "@/components/ui/card"

type LoadingCardProps = {
  className?: string
}

// Card « Chargement… » pulsante, partagée par VoteRoute (garde
// isFromFactory/deploymentBlock) et Voting (garde d'hydratation + branche
// non-menu) : seul l'habillage (className, posé par l'appelant) diffère entre
// les trois usages.
const LoadingCard = ({ className }: LoadingCardProps) => (
  <Card className={`animate-pulse ${className ?? ""}`}>
    <CardHeader>
      <CardTitle>Chargement…</CardTitle>
    </CardHeader>
  </Card>
)

export default LoadingCard
