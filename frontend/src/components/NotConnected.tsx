import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"

const NotConnected = () => {
  return (
    <Card className="mx-auto mt-16 max-w-md">
      <CardHeader>
        <CardTitle>Bienvenue sur la dApp de vote</CardTitle>
        <CardDescription>
          Connectez votre portefeuille pour accéder au système de vote.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          Utilisez le bouton en haut de la page pour vous connecter.
        </p>
      </CardContent>
    </Card>
  )
}

export default NotConnected
