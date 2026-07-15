'use client'

import { useAccount, useReadContract } from "wagmi"
import type { Address } from "viem"
import { contractAbi } from "@/constants"

// Libellés français des 6 phases du workflow (ordre = valeur de l'enum
// WorkflowStatus). Volontairement COURTS et parallèles (dépôt ouvert/clos, vote
// ouvert/clos) : le bandeau les pose dans une colonne 33vw à côté du rôle
// « Propriétaire · Électeur », et un libellé long (l'ancien « Fin de la session
// de vote ») poussait Phase et Rôle sur deux lignes. Le vocabulaire « dépôt »
// fait écho à l'entrée d'action « Déposer » du SectionMenu.
export const WORKFLOW_STATUS_LABELS = [
  "Inscription",
  "Dépôt ouvert",
  "Dépôt clos",
  "Vote ouvert",
  "Vote clos",
  "Votes comptés",
] as const

export type VotingRole = {
  isOwner: boolean
  // Adresse du propriétaire, pas seulement le booléen : la chaîne
  // d'inscription la signale nommément parmi les électeurs.
  owner: Address | undefined
  isVoter: boolean
  hasVoted: boolean
  votedProposalId: number | undefined
  proposalsCount: number | undefined
  status: number | undefined
  statusLabel: string | undefined
  currentRound: number | undefined
  awaitingOwnerTieBreak: boolean
  isLoading: boolean
  refetch: () => void
}

/**
 * Source unique de vérité pour le rôle de l'utilisateur connecté (owner / électeur)
 * et pour la phase courante du workflow. Tous les composants qui conditionnent
 * leur affichage sur le rôle ou la phase consomment ce hook.
 *
 * Paramétré par `votingAddress` : ce n'est plus une constante unique depuis
 * que Voting est déployé en clone par VotingFactory, chaque vote a sa propre
 * adresse (cf. /vote/[address]).
 */
export const useVotingRole = (votingAddress: Address): VotingRole => {
  const { address } = useAccount()

  const ownerQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "owner",
  })

  const statusQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "workflowStatus",
  })

  // Lectures publiques simples (pas de modifier, pas besoin de `account`) :
  // le tour de départage en cours, et si le tour MAX_ROUNDS est resté à
  // égalité en attente d'un resolveTie par l'owner.
  const currentRoundQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "currentRound",
  })

  const awaitingOwnerTieBreakQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "awaitingOwnerTieBreak",
  })

  // getVoter porte le modifier onlyVoters : un eth_call sans signataire envoie
  // msg.sender = adresse zéro, qui n'est électeur de rien et ferait revert
  // l'appel pour tout le monde. On précise donc `account` pour que le call
  // simule l'appel depuis l'adresse réellement connectée. Un visiteur non
  // enregistré fera quand même échouer cet appel : c'est le signal attendu
  // qu'il n'est pas électeur, pas un bug à corriger.
  const voterQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "getVoter",
    args: address ? [address] : undefined,
    account: address,
    query: {
      enabled: Boolean(address),
    },
  })

  const isOwner = Boolean(
    address && ownerQuery.data && address.toLowerCase() === ownerQuery.data.toLowerCase()
  )

  // Un getVoter en échec (visiteur non enregistré, ou owner non électeur) est
  // absorbé ici : on ne propage pas l'erreur, on la traduit en "pas électeur".
  const voter = voterQuery.isSuccess ? voterQuery.data : undefined
  const isVoter = Boolean(voter?.isRegistered)
  const hasVoted = Boolean(voter?.hasVoted)
  // votedProposalId reste STALE (tour précédent) côté contrat tant que
  // hasVoted est false pour le tour courant : on ne l'expose donc jamais
  // dans ce cas, jamais un id périmé affiché comme si c'était le vote actuel.
  const votedProposalId = voter?.hasVoted ? Number(voter.votedProposalId) : undefined
  const proposalsCount = voter?.proposalsCount !== undefined ? Number(voter.proposalsCount) : undefined

  const status = statusQuery.data !== undefined ? Number(statusQuery.data) : undefined
  const statusLabel = status !== undefined ? WORKFLOW_STATUS_LABELS[status] : undefined
  const currentRound = currentRoundQuery.data !== undefined ? Number(currentRoundQuery.data) : undefined
  const awaitingOwnerTieBreak = Boolean(awaitingOwnerTieBreakQuery.data)

  const isLoading =
    ownerQuery.isLoading ||
    statusQuery.isLoading ||
    currentRoundQuery.isLoading ||
    awaitingOwnerTieBreakQuery.isLoading ||
    (Boolean(address) && voterQuery.isLoading)

  const refetch = () => {
    ownerQuery.refetch()
    statusQuery.refetch()
    currentRoundQuery.refetch()
    awaitingOwnerTieBreakQuery.refetch()
    if (address) voterQuery.refetch()
  }

  return {
    isOwner,
    owner: ownerQuery.data,
    isVoter,
    hasVoted,
    votedProposalId,
    proposalsCount,
    status,
    statusLabel,
    currentRound,
    awaitingOwnerTieBreak,
    isLoading,
    refetch,
  }
}
