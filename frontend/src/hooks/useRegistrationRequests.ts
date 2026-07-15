'use client'

import { useCallback } from "react"
import { parseAbiItem, type Address } from "viem"
import { useEventDb, type PublicClient } from "@/hooks/useEventDb"
import { getLogsChunked } from "@/lib/getLogsChunked"

const registrationRequestedEvent = parseAbiItem(
  "event RegistrationRequested(address indexed requester, string message)"
)

export type RegistrationRequest = {
  requester: Address
  message: string
}

export type RegistrationRequestsResult = {
  requests: RegistrationRequest[]
  isLoading: boolean
  // true si le dernier getLogs a échoué : `requests` garde alors sa dernière
  // valeur connue, jamais remplacée par [], pour ne pas confondre "la lecture
  // a échoué" avec "aucune demande en attente" (deux affirmations distinctes).
  isError: boolean
  refetch: () => void
}

/**
 * Base de données pure construite depuis les events RegistrationRequested :
 * requestRegistration n'accorde et ne stocke rien en storage (cf. son
 * natspec côté contrat), donc "qui a demandé, et avec quel message" ne vit
 * QUE dans les logs, comme useProposals/useVoters reconstruisent leurs
 * listes depuis ProposalRegistered/VoterRegistered.
 *
 * Cette même liste sert deux usages différents côté composants :
 * - un visiteur connecté y cherche sa propre adresse pour savoir s'il a déjà
 *   demandé (getVoter est fermé onlyVoters, impossible à interroger avant
 *   d'être électeur — voir RequestRegistration.tsx) ;
 * - l'owner l'affiche en entier, MOINS les adresses déjà présentes dans
 *   useVoters (déjà approuvées), pour ne proposer "Ajouter" que sur les
 *   demandes encore en attente (voir RegistrationRequests.tsx).
 *
 * Squelette (usePublicClient/useState/try-catch/useEffect) factorisé dans
 * useEventDb : seule reste ici la logique de domaine (event, décodage).
 */
export const useRegistrationRequests = (
  votingAddress: Address,
  deploymentBlock: bigint
): RegistrationRequestsResult => {
  const fetchRequests = useCallback(
    async (publicClient: PublicClient) => {
      const logs = await getLogsChunked(publicClient, {
        address: votingAddress,
        event: registrationRequestedEvent,
        fromBlock: deploymentBlock,
        toBlock: "latest",
      })

      return logs
        .map((log) => ({ requester: log.args.requester, message: log.args.message ?? "" }))
        .filter((r): r is RegistrationRequest => Boolean(r.requester))
    },
    [votingAddress, deploymentBlock]
  )

  const { data: requests, isLoading, isError, refetch } = useEventDb<RegistrationRequest[]>(
    [],
    fetchRequests
  )

  return { requests, isLoading, isError, refetch }
}
