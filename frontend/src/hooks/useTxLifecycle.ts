'use client'

import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { useWriteContract, useWaitForTransactionReceipt } from "wagmi"
import type { TransactionReceipt } from "viem"

/**
 * Plomberie commune à toute écriture on-chain suivie d'un toast : envoi de la
 * transaction (useWriteContract), attente du reçu (useWaitForTransactionReceipt),
 * puis toast + reset selon l'issue. Factorisé depuis useVotingWrite et son
 * frère useCreateVoting, qui ne différaient que sur le traitement du succès
 * (toast "Transaction confirmée" pour l'un, décodage du log VotingCreated
 * pour l'autre) : ce hook ne toaste donc RIEN sur le succès, il délègue tout
 * à `onSuccess(receipt)`, propre à chaque appelant.
 *
 * Deux pièges à ne pas rater :
 * - le rejet MetaMask est une erreur du write (`error`), pas un crash : on la
 *   traduit en toast et le bouton se réactive puisque `isPending` retombe.
 * - un reçu miné n'est pas forcément un succès : `receipt.status` vaut
 *   'success' OU 'reverted' (cf. node_modules/viem/_types/types/transaction.d.ts).
 *   Un revert doit produire un toast d'erreur, jamais l'appel à `onSuccess`.
 *
 * `onSuccess` passe par une ref plutôt que directement dans les deps du
 * useEffect du reçu : ça évite d'imposer un useCallback à chaque appelant
 * pour obtenir une référence stable. La ref est réécrite à chaque rendu, donc
 * l'effet appelle toujours la version la plus récente ; il ne se rejoue de
 * toute façon qu'à l'arrivée d'un nouveau reçu, puis reset() efface hash et
 * receipt.
 */
export const useTxLifecycle = (onSuccess: (receipt: TransactionReceipt) => void) => {
  const onSuccessRef = useRef(onSuccess)
  onSuccessRef.current = onSuccess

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
      onSuccessRef.current(receipt)
    } else {
      toast.error("Transaction annulée par le contrat")
    }
    reset()
  }, [receipt, reset])

  // Le bouton doit rester désactivé pendant la signature ET la confirmation.
  const isPending = isSigning || isConfirming

  return { writeContract, isPending }
}
