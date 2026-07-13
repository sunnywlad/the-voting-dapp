'use client'

import { useState } from "react"
import { isAddress, type Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { useVotingWrite } from "@/hooks/useVotingWrite"

type AddVoterProps = {
  votingAddress: Address
  status: number | undefined
  refetch: () => void
}

/**
 * Panneau owner : enregistrement d'un électeur. addVoter revert hors phase
 * RegisteringVoters (status 0) : le panneau ne s'affiche donc que là,
 * disparaît entièrement ensuite (cf. rapport Étape 8).
 */
const AddVoter = ({ votingAddress, status, refetch }: AddVoterProps) => {
  const [address, setAddress] = useState("")
  const { write, isPending } = useVotingWrite(votingAddress, () => {
    setAddress("")
    refetch()
  })

  if (status !== 0) return null

  const isValid = isAddress(address)

  const handleAddVoter = () => {
    if (!isValid) return
    write("addVoter", [address])
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ajouter un électeur</CardTitle>
        <CardDescription>Réservé au propriétaire du contrat</CardDescription>
      </CardHeader>
      <CardContent className="flex items-center gap-2">
        <Input
          placeholder="0x..."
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
