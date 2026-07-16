'use client'

import { useState } from "react"
import { isAddress, type Address } from "viem"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Chevron } from "@/components/VoterList"
import { useVotingWrite } from "@/hooks/useVotingWrite"

type AddVoterProps = {
  votingAddress: Address
  status: number | undefined
  refetch: () => void
  // Notifie Voting AVANT l'envoi (cf. son commentaire sur `inFlight`) : la
  // chaîne d'inscription affiche ainsi l'adresse dans l'anneau dès la
  // signature, sans attendre le reçu ni le refetch.
  onSubmitted?: (address: Address) => void
  // Mode panneau (colonne du SectionMenu, phase 0) : l'entrée « Ajouter » du
  // menu nomme déjà la section, l'en-tête de carte disparaît donc — même
  // grammaire que VotePanel/VoterPanel.
  panel?: boolean
}

/**
 * Panneau owner : enregistrement d'un électeur. addVoter revert hors phase
 * RegisteringVoters (status 0) : le panneau ne s'affiche donc que là,
 * disparaît entièrement ensuite (cf. rapport Étape 8).
 */
const AddVoter = ({ votingAddress, status, refetch, onSubmitted, panel = false }: AddVoterProps) => {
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
      {!panel && (
        <CardHeader>
          <CardTitle>Ajouter un électeur</CardTitle>
        </CardHeader>
      )}
      <CardContent className="flex flex-col gap-2">
        {/* Le déclencheur « Ajouter » + triangle AU-DESSUS du champ, texte
            Libre Baskerville + triangle couché après le texte (action de
            saisie) — même idiome que « Voter »/« Déposer », jamais un bouton
            plein. */}
        <button
          type="button"
          onClick={handleAddVoter}
          disabled={isPending || !isValid}
          className="group flex cursor-pointer items-center gap-2 self-start disabled:cursor-default"
        >
          <span className="font-serif text-base text-foreground">Ajouter</span>
          {/* Le libellé reste à pleine encre même désactivé (champ vide) ; c'est
              le triangle seul qui porte l'atténuation de l'état inactif. */}
          <span className="transition-opacity group-disabled:opacity-40">
            <Chevron open={false} direction="right" />
          </span>
        </button>
        <Input
          placeholder="0x…"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          disabled={isPending}
          aria-invalid={address.length > 0 && !isValid}
        />
      </CardContent>
    </Card>
  )
}

export default AddVoter
