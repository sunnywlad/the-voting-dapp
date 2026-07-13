'use client'

import { useCallback } from "react"
import { parseAbiItem, type Address } from "viem"
import { useEventDb, type PublicClient } from "@/hooks/useEventDb"

// `indexed` est obligatoire ici, et n'est pas décoratif : le contrat durci
// déclare `VoterRegistered(address indexed voterAddress)`, donc l'adresse voyage
// dans topics[1], pas dans data. Une signature sans `indexed` produit pourtant le
// MÊME topic0 (le hash ignore le mot-clé), si bien que getLogs ramène quand même
// les logs — mais viem cherche alors l'adresse dans un `data` vide, échoue à la
// décoder et, en mode non strict, renvoie `args.voterAddress === undefined`.
// Le filtre en aval jetait donc silencieusement tous les électeurs.
const voterRegisteredEvent = parseAbiItem("event VoterRegistered(address indexed voterAddress)")

export type VotersResult = {
  voters: Address[]
  isLoading: boolean
  // true si le dernier getLogs a échoué : `voters` garde alors sa dernière
  // valeur connue, jamais remplacée par [], pour ne pas confondre "la lecture
  // a échoué" avec "il n'y a aucun électeur" (deux affirmations distinctes).
  isError: boolean
  refetch: () => void
}

/**
 * Liste des électeurs enregistrés, reconstruite depuis les events
 * VoterRegistered (getLogs depuis deploymentBlock). Contrairement à
 * getOneProposal, getLogs ne passe par aucun modifier onlyVoters : ce hook
 * est lisible par n'importe qui, connecté ou non, d'où l'absence du piège
 * `account` rencontré dans useProposals/useVotingRole.
 *
 * Le contrat expose aussi Voted(address voter, uint proposalId), mais chaque
 * Proposal lue par useProposals porte déjà son voteCount agrégé
 * (getOneProposal) : reconstruire un décompte parallèle depuis les logs
 * Voted n'apporterait rien à l'UI actuelle, donc pas de hook dédié pour cet
 * event ici.
 *
 * Paramétré par `votingAddress` et `deploymentBlock` : ce ne sont plus des
 * constantes uniques depuis le passage en clone-factory (cf. useProposals).
 *
 * Squelette (usePublicClient/useState/try-catch/useEffect) factorisé dans
 * useEventDb : seule reste ici la logique de domaine (event, décodage).
 */
export const useVoters = (votingAddress: Address, deploymentBlock: bigint): VotersResult => {
  const fetchVoters = useCallback(
    async (publicClient: PublicClient) => {
      const logs = await publicClient.getLogs({
        address: votingAddress,
        event: voterRegisteredEvent,
        fromBlock: deploymentBlock,
        toBlock: "latest",
      })

      return logs
        .map((log) => log.args.voterAddress)
        .filter((voterAddress): voterAddress is Address => Boolean(voterAddress))
    },
    [votingAddress, deploymentBlock]
  )

  const { data: voters, isLoading, isError, refetch } = useEventDb<Address[]>([], fetchVoters)

  return { voters, isLoading, isError, refetch }
}
