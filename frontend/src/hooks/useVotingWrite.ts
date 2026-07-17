'use client'

import type { Address } from "viem"
import { toast } from "sonner"
import { contractAbi } from "@/constants"
import { useTxLifecycle } from "@/hooks/useTxLifecycle"

// Noms des fonctions non-view de l'ABI : sécurise l'appel à `write` sans
// dupliquer la liste à la main.
type VotingFunctionName = Extract<
  (typeof contractAbi)[number],
  { type: "function"; stateMutability: "nonpayable" }
>["name"]

/**
 * Pattern d'écriture réutilisable, instancié une fois par bouton d'action
 * (addVoter ici, sept autres fonctions à l'Étape 6). La plomberie commune
 * (envoi, attente du reçu, toasts d'échec, les deux pièges MetaMask/revert)
 * vit dans useTxLifecycle ; ce hook n'ajoute que le traitement du succès :
 * toast "Transaction confirmée" puis `onSuccess?.()` de l'appelant.
 *
 * Paramétré par `votingAddress` : chaque clone déployé par VotingFactory a sa
 * propre adresse, ce n'est plus une constante unique (cf. useVotingRole). Pour
 * l'écriture sur la factory elle-même (createVoting), voir le hook frère
 * useCreateVoting, qui repose sur le même useTxLifecycle.
 */
export const useVotingWrite = (votingAddress: Address, onSuccess?: () => void) => {
  const { writeContract, isPending } = useTxLifecycle(() => {
    toast.success("Transaction confirmée")
    onSuccess?.()
  })

  const write = (functionName: VotingFunctionName, args?: readonly unknown[]) => {
    writeContract({
      address: votingAddress,
      abi: contractAbi,
      functionName,
      args,
    } as Parameters<typeof writeContract>[0])
  }

  return { write, isPending }
}
