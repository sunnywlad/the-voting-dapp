'use client'

import { useEffect } from "react"
import { toast } from "sonner"
import { useWriteContract, useWaitForTransactionReceipt } from "wagmi"
import type { Address } from "viem"
import { contractAbi } from "@/constants"

// Noms des fonctions non-view de l'ABI : sécurise l'appel à `write` sans
// dupliquer la liste à la main.
type VotingFunctionName = Extract<
  (typeof contractAbi)[number],
  { type: "function"; stateMutability: "nonpayable" }
>["name"]

/**
 * Pattern d'écriture réutilisable : envoi de la transaction (useWriteContract),
 * attente du reçu (useWaitForTransactionReceipt), puis toast + refetch selon
 * l'issue. Instancié une fois par bouton d'action (addVoter ici, sept autres
 * fonctions à l'Étape 6).
 *
 * Deux pièges à ne pas rater :
 * - le rejet MetaMask est une erreur du write (`error`), pas un crash : on la
 *   traduit en toast et le bouton se réactive puisque `isPending` retombe.
 * - un reçu miné n'est pas forcément un succès : `receipt.status` vaut
 *   'success' OU 'reverted' (cf. node_modules/viem/_types/types/transaction.d.ts).
 *   Un revert doit produire un toast d'erreur, jamais le refetch de succès.
 *
 * Paramétré par `votingAddress` : chaque clone déployé par VotingFactory a sa
 * propre adresse, ce n'est plus une constante unique (cf. useVotingRole). Pour
 * l'écriture sur la factory elle-même (createVoting), voir le hook frère
 * useCreateVoting, qui suit exactement ce même pattern toast/reçu.
 */
export const useVotingWrite = (votingAddress: Address, onSuccess?: () => void) => {
  const {
    writeContract,
    data: hash,
    error: writeError,
    isPending: isSigning,
    reset,
  } = useWriteContract()

  const {
    data: receipt,
    isFetching: isConfirming,
    isError: isReceiptError,
    error: receiptError,
  } = useWaitForTransactionReceipt({
    hash,
    query: { enabled: Boolean(hash) },
  })

  // Piège 1 : refus de signature (ou tout autre échec d'envoi) côté wallet.
  useEffect(() => {
    if (!writeError) return
    toast.error("Transaction refusée ou non envoyée", {
      description: writeError.message,
    })
    reset()
  }, [writeError, reset])

  // Erreur de récupération du reçu lui-même (RPC, timeout...).
  useEffect(() => {
    if (!isReceiptError) return
    toast.error("Impossible de confirmer la transaction", {
      description: receiptError?.message,
    })
    reset()
  }, [isReceiptError, receiptError, reset])

  // Piège 2 : le reçu est arrivé, mais miné ne veut pas dire réussi.
  useEffect(() => {
    if (!receipt) return
    if (receipt.status === "success") {
      toast.success("Transaction confirmée")
      onSuccess?.()
    } else {
      toast.error("Transaction annulée par le contrat")
    }
    reset()
  }, [receipt, onSuccess, reset])

  const write = (functionName: VotingFunctionName, args?: readonly unknown[]) => {
    writeContract({
      address: votingAddress,
      abi: contractAbi,
      functionName,
      args,
    } as Parameters<typeof writeContract>[0])
  }

  // Le bouton doit rester désactivé pendant la signature ET la confirmation.
  const isPending = isSigning || isConfirming

  return { write, isPending }
}
