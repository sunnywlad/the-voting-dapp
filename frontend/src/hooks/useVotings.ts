'use client'

import { useCallback } from "react"
import { parseAbiItem, type Address } from "viem"
import { factoryAddress, factoryDeploymentBlock, contractAbi } from "@/constants"
import { useEventDb, type PublicClient } from "@/hooks/useEventDb"

const votingCreatedEvent = parseAbiItem(
  "event VotingCreated(address indexed voting, address indexed owner, string subject)"
)

export type VotingSummary = {
  address: Address
  owner: Address
  createdAtBlock: bigint
  // Intitulé libre facultatif du vote (peut être une chaîne vide, cf.
  // createVoting côté contrat) : aucun fallback ici, c'est à l'affichage
  // (Home.tsx) de choisir un libellé sobre pour le cas vide.
  subject: string
  // undefined si la lecture de workflowStatus a échoué pour ce vote (RPC,
  // clone non répondant...) : on ne bloque pas la liste entière pour un
  // seul vote en défaut, il apparaît juste avec une phase inconnue.
  status: number | undefined
}

export type VotingsResult = {
  votings: VotingSummary[]
  isLoading: boolean
  // true si le dernier getLogs de la factory a échoué : `votings` garde alors
  // sa dernière valeur connue, jamais remplacée par [], pour ne pas confondre
  // "la lecture a échoué" avec "aucun vote créé" (deux affirmations
  // distinctes).
  isError: boolean
  refetch: () => void
}

/**
 * Base de données pure construite depuis les events VotingCreated de la
 * factory (getLogs depuis factoryDeploymentBlock), sur le même principe que
 * useProposals/useVoters côté vote individuel. Le blockNumber de chaque log
 * sert de deploymentBlock à getLogs sur ce clone précis (cf. VoteRoute.tsx).
 *
 * Pour chaque vote, on lit ensuite workflowStatus afin de trier les votes en
 * cours en tête de liste. Un vrai multicall3 aurait batché ces lectures en un
 * seul appel RPC, mais le réseau hardhat local utilisé ici (voir
 * node_modules/viem/chains, définition `hardhat`) ne déclare aucune adresse
 * multicall3 : `publicClient.multicall` échouerait donc sans déploiement
 * manuel supplémentaire. On se rabat sur des lectures individuelles en
 * parallèle (Promise.all), ce qui reste correct pour le nombre de votes
 * attendu ici.
 *
 * Squelette (usePublicClient/useState/try-catch/useEffect) factorisé dans
 * useEventDb : seule reste ici la logique de domaine (event, lectures
 * workflowStatus, tri par statut).
 */
export const useVotings = (): VotingsResult => {
  const fetchVotings = useCallback(async (publicClient: PublicClient) => {
    const logs = await publicClient.getLogs({
      address: factoryAddress,
      event: votingCreatedEvent,
      fromBlock: factoryDeploymentBlock,
      toBlock: "latest",
    })

    const base = logs
      .map((log) => ({
        address: log.args.voting,
        owner: log.args.owner,
        createdAtBlock: log.blockNumber,
        subject: log.args.subject ?? "",
      }))
      .filter(
        (v): v is { address: Address; owner: Address; createdAtBlock: bigint; subject: string } =>
          Boolean(v.address) && Boolean(v.owner) && v.createdAtBlock !== null
      )

    const statuses = await Promise.all(
      base.map((v) =>
        publicClient
          .readContract({
            address: v.address,
            abi: contractAbi,
            functionName: "workflowStatus",
          })
          .then((s) => Number(s))
          .catch(() => undefined)
      )
    )

    const results: VotingSummary[] = base.map((v, i) => ({
      ...v,
      status: statuses[i],
    }))

    // Tri : votes en cours (status !== 5, ou statut inconnu) d'abord, les
    // plus récents en tête au sein de chaque groupe.
    results.sort((a, b) => {
      const aDone = a.status === 5
      const bDone = b.status === 5
      if (aDone !== bDone) return aDone ? 1 : -1
      if (a.createdAtBlock === b.createdAtBlock) return 0
      return a.createdAtBlock > b.createdAtBlock ? -1 : 1
    })

    return results
  }, [])

  const { data: votings, isLoading, isError, refetch } = useEventDb<VotingSummary[]>(
    [],
    fetchVotings
  )

  return { votings, isLoading, isError, refetch }
}
