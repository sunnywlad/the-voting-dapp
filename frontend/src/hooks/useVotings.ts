'use client'

import { useCallback, useEffect, useState } from "react"
import { usePublicClient } from "wagmi"
import { parseAbiItem, type Address } from "viem"
import { factoryAddress, factoryDeploymentBlock, contractAbi } from "@/constants"
import type { PublicClient } from "@/hooks/useEventDb"
import { getLogsChunked } from "@/lib/getLogsChunked"

const votingCreatedEvent = parseAbiItem(
  "event VotingCreated(address indexed voting, address indexed owner, string subject)"
)

// Taille d'une tranche de pagination, en blocs : c'est aussi la fenêtre par
// défaut chargée au premier rendu (les DEFAULT_WINDOW_BLOCKS derniers blocs,
// ~33h sur Sepolia à ~12s/bloc), et le pas de recul de "charger les votes
// plus anciens". Même ordre de grandeur que MAX_BLOCK_RANGE de
// getLogsChunked, mais un concept distinct : celui-là plafonne UNE requête
// eth_getLogs, celui-ci borne la fenêtre metier chargée par défaut.
const DEFAULT_WINDOW_BLOCKS = BigInt(10_000)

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
  // Recule d'une tranche de DEFAULT_WINDOW_BLOCKS vers le passé, en
  // accumulant avec ce qui est déjà chargé. No-op si hasMore est faux ou si
  // une lecture est déjà en cours.
  loadMore: () => void
  // Remplace entièrement la liste affichée par la plage [fromBlock, toBlock]
  // donnée (recherche par date, cf. Home.tsx) — pas une accumulation : une
  // recherche par date est une nouvelle fenêtre, pas un ajout à la
  // pagination par défaut. loadMore() reprend ensuite le recul en arrière
  // depuis cette nouvelle fromBlock.
  loadRange: (fromBlock: bigint, toBlock: bigint) => void
  // Faux une fois factoryDeploymentBlock atteint : plus rien à charger avant.
  hasMore: boolean
  oldestBlockLoaded: bigint | undefined
  newestBlockLoaded: bigint | undefined
}

/**
 * Un getLogs (déjà chunké) + lecture workflowStatus pour chaque vote trouvé
 * dans la plage [fromBlock, toBlock]. Factorisé pour être appelé aussi bien
 * par le chargement initial, loadMore, loadRange que refetch : chacun ne
 * varie que par la plage de blocs interrogée.
 *
 * Un vrai multicall3 aurait batché ces lectures workflowStatus en un seul
 * appel RPC, mais le réseau hardhat local utilisé ici ne déclare aucune
 * adresse multicall3 (cf. node_modules/viem/chains, définition `hardhat`) :
 * publicClient.multicall échouerait donc sans déploiement manuel
 * supplémentaire. On se rabat sur des lectures individuelles en parallèle
 * (Promise.all), correct ici puisque ce sont des readContract, pas des
 * getLogs.
 */
async function fetchVotingsRange(
  publicClient: PublicClient,
  fromBlock: bigint,
  toBlock: bigint
): Promise<VotingSummary[]> {
  const logs = await getLogsChunked(publicClient, {
    address: factoryAddress,
    event: votingCreatedEvent,
    fromBlock,
    toBlock,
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

  return base.map((v, i) => ({ ...v, status: statuses[i] }))
}

// Tri : votes en cours (status !== 5, ou statut inconnu) d'abord, les plus
// récents en tête au sein de chaque groupe.
function sortVotings(votings: VotingSummary[]): VotingSummary[] {
  const sorted = [...votings]
  sorted.sort((a, b) => {
    const aDone = a.status === 5
    const bDone = b.status === 5
    if (aDone !== bDone) return aDone ? 1 : -1
    if (a.createdAtBlock === b.createdAtBlock) return 0
    return a.createdAtBlock > b.createdAtBlock ? -1 : 1
  })
  return sorted
}

/**
 * Base de données pure construite depuis les events VotingCreated de la
 * factory, PAGINÉE : plus question de charger tout l'historique depuis
 * factoryDeploymentBlock d'entrée de jeu (ça a été le comportement d'origine,
 * devenu trop lourd en RPC à mesure que l'historique grandit). Le premier
 * rendu ne charge que les DEFAULT_WINDOW_BLOCKS derniers blocs ; loadMore()
 * recule d'une tranche supplémentaire par clic, en accumulant (dédoublonné
 * par adresse) avec ce qui est déjà chargé, jusqu'à factoryDeploymentBlock.
 *
 * Le blockNumber de chaque log sert de deploymentBlock à getLogs sur ce
 * clone précis (cf. VoteRoute.tsx).
 *
 * Le squelette usePublicClient/useState/try-catch a la même forme que
 * useEventDb, mais n'y passe pas directement : la pagination a besoin de
 * conserver un état (oldestBlockLoaded/newestBlockLoaded) et de fusionner
 * plutôt que remplacer selon l'appel (loadMore fusionne, refetch/loadRange
 * remplacent), ce que le fetcher unique de useEventDb ne permet pas
 * d'exprimer proprement.
 */
export const useVotings = (): VotingsResult => {
  const publicClient = usePublicClient()
  const [votings, setVotings] = useState<VotingSummary[]>([])
  const [oldestBlockLoaded, setOldestBlockLoaded] = useState<bigint | undefined>(undefined)
  const [newestBlockLoaded, setNewestBlockLoaded] = useState<bigint | undefined>(undefined)
  const [isLoading, setIsLoading] = useState(false)
  const [isError, setIsError] = useState(false)

  // Fusionne par adresse (un clone n'est déployé qu'une fois, donc une seule
  // entrée possible par adresse) ; `replace` vide d'abord l'accumulé courant,
  // utilisé par refetch/loadRange qui redérivent une fenêtre entière plutôt
  // que d'en ajouter un morceau.
  const mergeAndStore = useCallback((incoming: VotingSummary[], replace: boolean) => {
    setVotings((prev) => {
      const byAddress = new Map<Address, VotingSummary>()
      if (!replace) for (const v of prev) byAddress.set(v.address, v)
      for (const v of incoming) byAddress.set(v.address, v)
      return sortVotings(Array.from(byAddress.values()))
    })
  }, [])

  // Retourne le succès de la lecture : les trois appelants (loadMore,
  // loadRange, refetch) ne doivent avancer oldestBlockLoaded/newestBlockLoaded
  // QUE si la tranche a réellement été chargée, sans quoi une tranche en échec
  // serait marquée chargée alors que ses votes ont été silencieusement perdus.
  const runFetch = useCallback(
    async (fromBlock: bigint, toBlock: bigint, replace: boolean): Promise<boolean> => {
      if (!publicClient) return false
      setIsLoading(true)
      try {
        const range = await fetchVotingsRange(publicClient, fromBlock, toBlock)
        mergeAndStore(range, replace)
        setIsError(false)
        return true
      } catch {
        setIsError(true)
        return false
      } finally {
        setIsLoading(false)
      }
    },
    [publicClient, mergeAndStore]
  )

  // Chargement initial, une seule fois : les DEFAULT_WINDOW_BLOCKS derniers
  // blocs seulement.
  useEffect(() => {
    if (!publicClient || oldestBlockLoaded !== undefined) return
    let cancelled = false

    const run = async () => {
      setIsLoading(true)
      try {
        const latest = await publicClient.getBlockNumber()
        const from =
          latest - DEFAULT_WINDOW_BLOCKS > factoryDeploymentBlock
            ? latest - DEFAULT_WINDOW_BLOCKS
            : factoryDeploymentBlock
        const range = await fetchVotingsRange(publicClient, from, latest)
        if (cancelled) return
        mergeAndStore(range, true)
        setOldestBlockLoaded(from)
        setNewestBlockLoaded(latest)
        setIsError(false)
      } catch {
        if (!cancelled) setIsError(true)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [publicClient, oldestBlockLoaded, mergeAndStore])

  const hasMore = oldestBlockLoaded !== undefined && oldestBlockLoaded > factoryDeploymentBlock

  const loadMore = useCallback(() => {
    if (!hasMore || oldestBlockLoaded === undefined || isLoading) return
    const to = oldestBlockLoaded - BigInt(1)
    const from =
      to - DEFAULT_WINDOW_BLOCKS > factoryDeploymentBlock
        ? to - DEFAULT_WINDOW_BLOCKS
        : factoryDeploymentBlock
    runFetch(from, to, false).then((success) => {
      if (success) setOldestBlockLoaded(from)
    })
  }, [hasMore, oldestBlockLoaded, isLoading, runFetch])

  const loadRange = useCallback(
    (fromBlock: bigint, toBlock: bigint) => {
      runFetch(fromBlock, toBlock, true).then((success) => {
        if (!success) return
        setOldestBlockLoaded(fromBlock)
        setNewestBlockLoaded(toBlock)
      })
    },
    [runFetch]
  )

  const refetch = useCallback(() => {
    if (!publicClient || oldestBlockLoaded === undefined) return
    // Recharge toute la fenêtre déjà couverte, jusqu'au tout dernier bloc
    // courant (pas newestBlockLoaded, qui peut dater d'avant) : un refetch
    // (typiquement après createVoting) doit voir apparaître un vote tout
    // juste miné.
    publicClient.getBlockNumber().then((latest) => {
      runFetch(oldestBlockLoaded, latest, true).then((success) => {
        if (success) setNewestBlockLoaded(latest)
      })
    })
  }, [publicClient, oldestBlockLoaded, runFetch])

  return {
    votings,
    isLoading,
    isError,
    refetch,
    loadMore,
    loadRange,
    hasMore,
    oldestBlockLoaded,
    newestBlockLoaded,
  }
}
