'use client'

import { useAccount, useReadContract } from "wagmi"
import type { Address } from "viem"
import { contractAbi } from "@/constants"

export type VoterDetails = {
  isRegistered: boolean
  hasVoted: boolean
  proposalsCount: number
  votedProposalId: number
}

export type VoterDetailsResult = {
  details: VoterDetails | undefined
  isReadable: boolean
  // Le refus de lecture ne se déduit PAS de !isReadable : entre l'activation
  // de la requête et le début du fetch, isSuccess est encore false sans
  // qu'aucun revert n'ait eu lieu. Seul isError signale le vrai refus, sans
  // quoi l'avis "réservé aux électeurs" clignoterait à chaque clic, y compris
  // pour un électeur légitime.
  isDenied: boolean
  isLoading: boolean
}

/**
 * Lecture à la demande de getVoter(target), pour un votant CHOISI dans
 * VoterList (pas forcément l'utilisateur connecté, cf. useVotingRole qui ne
 * lit que son propre rôle).
 *
 * getVoter porte onlyVoters : un eth_call sans signataire enverrait
 * msg.sender = adresse zéro et ferait revert pour tout le monde, exactement
 * le même piège que dans useVotingRole.ts. On précise donc `account` avec
 * l'adresse CONNECTÉE (celle qui consulte), jamais `target` (celui qu'on
 * consulte) : c'est le lecteur qui doit être électeur, pas la cible.
 *
 * Un revert ici est le signal attendu qu'un visiteur connecté non électeur
 * (ou un owner qui ne s'est jamais whitelisté) n'a pas le droit de consulter
 * le détail d'un électeur : on l'absorbe via isSuccess, jamais propagé.
 */
export const useVoterDetails = (
  votingAddress: Address,
  target: Address | undefined
): VoterDetailsResult => {
  const { address } = useAccount()

  const voterQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "getVoter",
    args: target ? [target] : undefined,
    account: address,
    query: {
      enabled: Boolean(target) && Boolean(address),
    },
  })

  const data = voterQuery.isSuccess ? voterQuery.data : undefined
  const details: VoterDetails | undefined = data
    ? {
        isRegistered: data.isRegistered,
        hasVoted: data.hasVoted,
        proposalsCount: Number(data.proposalsCount),
        votedProposalId: Number(data.votedProposalId),
      }
    : undefined

  return {
    details,
    isReadable: voterQuery.isSuccess,
    isDenied: voterQuery.isError,
    isLoading: voterQuery.isLoading,
  }
}
