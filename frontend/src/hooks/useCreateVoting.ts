'use client'

import { toast } from "sonner"
import { decodeEventLog, type Address } from "viem"
import { factoryAbi, factoryAddress } from "@/constants"
import { useTxLifecycle } from "@/hooks/useTxLifecycle"

/**
 * Hook frère de useVotingWrite, même useTxLifecycle sous le capot, mais pour
 * l'unique écriture qui cible la factory plutôt qu'un vote : createVoting. Un
 * hook séparé plutôt qu'une extension générique de useVotingWrite, parce que
 * createVoting a un besoin propre que les écritures Voting n'ont pas :
 * récupérer l'adresse du clone fraîchement créé.
 *
 * createVoting ne renvoie son adresse qu'en valeur de retour Solidity, que
 * useWriteContract ne remonte jamais au frontend (il ne donne accès qu'au
 * hash de la transaction). On la récupère donc en décodant le log
 * VotingCreated du reçu : plus direct et sans ambiguïté qu'un refetch de la
 * liste des votes suivi d'un "le plus récent", qui serait incorrect si deux
 * votes sont créés à peu près au même moment par deux comptes différents.
 */
export const useCreateVoting = (onCreated: (votingAddress: Address) => void) => {
  const { writeContract, isPending } = useTxLifecycle((receipt) => {
    const log = receipt.logs.find(
      (l) => l.address.toLowerCase() === factoryAddress.toLowerCase()
    )
    const decoded = log
      ? (() => {
          try {
            return decodeEventLog({ abi: factoryAbi, data: log.data, topics: log.topics })
          } catch {
            return undefined
          }
        })()
      : undefined

    if (decoded?.eventName === "VotingCreated") {
      toast.success("Vote créé")
      onCreated(decoded.args.voting)
    } else {
      toast.error("Vote créé, mais son adresse n'a pas pu être lue")
    }
  })

  // `subject` est un intitulé libre facultatif (chaîne vide acceptée, le
  // contrat ne revert que si elle dépasse 140 octets, cf. SubjectTooLong côté
  // VotingFactory) : aucune validation ici, on transmet tel quel.
  const createVoting = (subject: string) => {
    writeContract({
      address: factoryAddress,
      abi: factoryAbi,
      functionName: "createVoting",
      args: [subject],
    })
  }

  return { createVoting, isPending }
}
