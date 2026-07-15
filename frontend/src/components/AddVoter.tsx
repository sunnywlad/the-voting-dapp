'use client'

import { useState } from "react"
import { isAddress, type Address } from "viem"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { useVotingWrite } from "@/hooks/useVotingWrite"

type AddVoterProps = {
  votingAddress: Address
  status: number | undefined
  refetch: () => void
  // Notifie Voting AVANT l'envoi (cf. son commentaire sur `inFlight`) : la
  // chaîne d'inscription affiche ainsi l'adresse dans l'anneau dès la
  // signature, sans attendre le reçu ni le refetch.
  onSubmitted?: (address: Address) => void
}

/**
 * Panneau owner : enregistrement d'un électeur. addVoter revert hors phase
 * RegisteringVoters (status 0) : le panneau ne s'affiche donc que là,
 * disparaît entièrement ensuite (cf. rapport Étape 8).
 */
const AddVoter = ({ votingAddress, status, refetch, onSubmitted }: AddVoterProps) => {
  const [address, setAddress] = useState("")
  const { write, isPending } = useVotingWrite(votingAddress, () => {
    setAddress("")
    refetch()
  })

  if (status !== 0) return null

  const isValid = isAddress(address)

  const handleAddVoter = () => {
    if (!isValid) return
    // isAddress() vient de garantir le format ci-dessus (isValid), mais ne
    // resserre pas le type de `address` lui-même (c'est un state string) :
    // cast explicite plutôt que de faire porter `Address` par le state.
    onSubmitted?.(address as Address)
    write("addVoter", [address])
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ajouter un électeur</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center gap-2">
        <Input
          placeholder="0x…"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          disabled={isPending}
          aria-invalid={address.length > 0 && !isValid}
        />
        <Button onClick={handleAddVoter} disabled={isPending || !isValid}>
          Ajouter
        </Button>
      </CardContent>
    </Card>
  )
}

export default AddVoter
