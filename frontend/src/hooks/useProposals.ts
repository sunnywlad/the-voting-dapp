'use client'

import { useCallback } from "react"
import { useReadContract } from "wagmi"
import { parseAbiItem, type Address } from "viem"
import { contractAbi } from "@/constants"
import { useEventDb, type PublicClient } from "@/hooks/useEventDb"
import { getLogsChunked } from "@/lib/getLogsChunked"

const proposalRegisteredEvent = parseAbiItem(
  "event ProposalRegistered(uint256 indexed proposalId, address indexed proposer, string description)"
)
const tieBreakStartedEvent = parseAbiItem("event TieBreakStarted(uint8 round)")
const votedEvent = parseAbiItem("event Voted(address indexed voter, uint256 indexed proposalId)")

export type Proposal = {
  id: number
  description: string
  // Électeur qui a soumis la proposition (ProposalRegistered.proposer) : sert
  // à l'agrégation "propositions par électeur" du dashboard (VoteDashboard).
  proposer: Address
  // Votes du tour EN COURS uniquement (cf. partitionnement ci-dessous), pas
  // un cumul toutes rondes confondues.
  currentRoundVoteCount: number
  // Bloc d'AJOUT de la proposition (ProposalRegistered.blockNumber) : sert à
  // la recherche par date dans ProposalSearch, comme VoterEntry.blockNumber
  // dans useVoters.
  blockNumber: bigint
  // Voix par tour, index r-1 = voix au tour r, pour r de 1 à currentRoundIndex.
  // OPTIONNEL : PlasmaGlobe fabrique un littéral Proposal sans ce champ dans
  // openPopover, un champ obligatoire le casserait.
  votesByRound?: number[]
}

export type ProposalsResult = {
  proposals: Proposal[]
  isLoading: boolean
  // undefined tant que le tour courant est le tour 1 : aucune restriction
  // d'éligibilité au vote (cf. setVote côté contrat, qui ne filtre qu'à
  // partir du tour 2). Un Set défini à partir du tour 2.
  eligibleProposalIds: Set<number> | undefined
  // Propositions dont currentRoundVoteCount égale le winningCount public du
  // tour en cours : le choix proposé à l'owner par resolveTie quand
  // awaitingOwnerTieBreak vaut true (cf. AdminPanel).
  tiedLeaderIds: Set<number>
  // Nombre TOTAL de logs Voted du tour en cours, GENESIS (id 0) compris :
  // sert de numérateur au taux de participation (VoteDashboard). Distinct de
  // la somme des currentRoundVoteCount des `proposals`, qui exclurait un vote
  // GENESIS puisque cet id n'a jamais de carte (cf. commentaire plus bas).
  currentRoundTotalVotes: number
  // Adresses (LOWERCASED) ayant voté au tour EN COURS : sert au critère
  // "a voté au dernier tour" de VoterSearch, sans lecture de chaîne
  // supplémentaire, `votedLogs` étant déjà chargé pour les compteurs par
  // tour ci-dessus.
  votersCurrentRound: Set<string>
  // true si le dernier getLogs a échoué (RPC en défaut, etc). Une lecture en
  // échec n'est PAS un vote de moins : `proposals` garde son dernier contenu
  // valide, jamais écrasé par [], pour ne pas mentir en affichant "aucune
  // proposition" là où on ne sait simplement pas.
  isError: boolean
  refetch: () => void
}

// Les quatre valeurs dérivées ci-dessus doivent être remplacées ATOMIQUEMENT
// (un seul setState) à chaque fetch réussi : elles sont toutes recalculées à
// partir des mêmes logs et des mêmes lectures winningCount/previousWinningCount,
// un rendu qui n'en verrait que certaines mises à jour serait incohérent.
type ProposalsData = {
  proposals: Proposal[]
  eligibleProposalIds: Set<number> | undefined
  tiedLeaderIds: Set<number>
  currentRoundTotalVotes: number
  votersCurrentRound: Set<string>
}

const initialProposalsData: ProposalsData = {
  proposals: [],
  eligibleProposalIds: undefined,
  tiedLeaderIds: new Set(),
  currentRoundTotalVotes: 0,
  votersCurrentRound: new Set(),
}

/**
 * Base de données pure construite depuis les events, lisible par n'importe
 * qui connecté ou non : ProposalRegistered donne id + description en un seul
 * getLogs, ce qui rend inutile getOneProposal (qui portait onlyVoters et
 * bloquait tout visiteur non électeur — c'était l'ancien isReadable, qui
 * n'a plus lieu d'être).
 *
 * Les compteurs de votes PAR TOUR sont reconstruits côté client par
 * PARTITIONNEMENT DE LOGS, sans jamais lire getOneProposal :
 * - TieBreakStarted donne le numéro de bloc où chaque nouveau tour démarre
 *   (le tour 1 démarre implicitement à deploymentBlock) ;
 * - chaque log Voted est rangé dans le tour correspondant à l'intervalle de
 *   blocs [borne, borne suivante[ dans lequel tombe son blockNumber ;
 * - le tour courant est donc simplement (nombre de bornes trouvées) + 1.
 *
 * Ce partitionnement suppose qu'aucun Voted n'est miné dans le même bloc que
 * le TieBreakStarted qui ouvre le tour suivant : vrai par construction,
 * puisque tallyVotes ne peut être appelée qu'après endVotingSession, donc
 * plus aucun vote ne peut être déposé pour le tour qui vient de se clore.
 *
 * Cas limites couverts sans garde supplémentaire (cf. tallyVotes côté
 * contrat) : winningCount/previousWinningCount ne valent 0 que quand ce tour
 * n'a reçu aucun vote, auquel cas tiedLeadersCount vaut au plus 1 et ni un
 * nouveau tour ni awaitingOwnerTieBreak ne sont déclenchés — donc
 * eligibleProposalIds et tiedLeaderIds ne sont jamais lus dans un état où un
 * faux 0 == 0 égalerait toutes les propositions à tort.
 *
 * Paramétré par `votingAddress` (adresse du clone) et `deploymentBlock` (borne
 * basse des getLogs, prise du log VotingCreated de CE vote, pas de la factory
 * — voir VoteRoute.tsx) : ce ne sont plus des constantes uniques.
 *
 * Squelette (usePublicClient/useState/try-catch/useEffect) factorisé dans
 * useEventDb : les quatre valeurs dérivées sont bundlées en un seul objet
 * ProposalsData pour être remplacées d'un coup, jamais indépendamment (cf.
 * son commentaire ci-dessus). Le fetcher dépend en plus de
 * winningCountQuery.data/previousWinningCountQuery.data : son identité change
 * quand ces lectures aboutissent, ce qui redéclenche le fetch via le
 * useEffect(fetchData, [fetchData]) interne à useEventDb — exactement le
 * comportement d'origine.
 */
export const useProposals = (votingAddress: Address, deploymentBlock: bigint): ProposalsResult => {
  // Lectures publiques simples, sans `account` : winningCount/previousWinningCount
  // n'ont aucun modifier onlyVoters côté contrat.
  const winningCountQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "winningCount",
  })

  const previousWinningCountQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "previousWinningCount",
  })

  const fetchProposals = useCallback(
    async (publicClient: PublicClient): Promise<ProposalsData> => {
      // Les trois getLogs s'enchaînent SÉQUENTIELLEMENT (jamais Promise.all) :
      // le fournisseur RPC (Infura, plan gratuit) applique un rate limit qui a
      // déjà produit un 429 sur trois getLogs simultanés.
      const proposalLogs = await getLogsChunked(publicClient, {
        address: votingAddress,
        event: proposalRegisteredEvent,
        fromBlock: deploymentBlock,
        toBlock: "latest",
      })
      const tieBreakLogs = await getLogsChunked(publicClient, {
        address: votingAddress,
        event: tieBreakStartedEvent,
        fromBlock: deploymentBlock,
        toBlock: "latest",
      })
      const votedLogs = await getLogsChunked(publicClient, {
        address: votingAddress,
        event: votedEvent,
        fromBlock: deploymentBlock,
        toBlock: "latest",
      })

      // GENESIS (id 0) n'émet jamais ProposalRegistered (cf.
      // startProposalsRegistering) : il n'apparaît donc jamais ici, comme
      // avant. Elle reste néanmoins un id votable côté contrat, mais sans
      // bouton dans l'UI puisqu'elle n'a jamais de carte à afficher.
      const base = proposalLogs
        .map((log) => ({
          id: log.args.proposalId,
          proposer: log.args.proposer,
          description: log.args.description ?? "",
          // `blockNumber` peut être `null` sur un getLogs portant sur un bloc
          // non finalisé (tag "pending") : ce n'est jamais le cas ici, où
          // fromBlock/toBlock désignent des blocs minés, mais on retombe sur
          // BigInt(0) plutôt que de propager un null qui casserait les
          // comparaisons BigInt de ProposalSearch.
          blockNumber: log.blockNumber ?? BigInt(0),
        }))
        .filter(
          (p): p is { id: bigint; proposer: Address; description: string; blockNumber: bigint } =>
            p.id !== undefined && Boolean(p.proposer)
        )
        .map((p) => ({
          id: Number(p.id),
          proposer: p.proposer,
          description: p.description,
          blockNumber: p.blockNumber,
        }))
        .sort((a, b) => a.id - b.id)

      // Bornes de blocs : boundaries[i] = bloc où le tour (i + 2) a démarré.
      const boundaries = tieBreakLogs
        .map((log) => log.blockNumber)
        .filter((b): b is bigint => b !== null)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

      const currentRoundIndex = boundaries.length + 1

      const roundOf = (blockNumber: bigint | null): number => {
        if (blockNumber === null) return currentRoundIndex
        let round = 1
        for (const boundary of boundaries) {
          if (blockNumber >= boundary) round++
        }
        return round
      }

      const countsByRound = new Map<number, Map<number, number>>()
      // Électeurs ayant voté au tour EN COURS (lowercased) : cf. le champ
      // `votersCurrentRound` de ProposalsData, même partitionnement par bloc
      // que les compteurs par tour ci-dessous, sur ce même `votedLogs`.
      const votersCurrentRound = new Set<string>()
      for (const log of votedLogs) {
        const id = log.args.proposalId
        if (id === undefined) continue
        const round = roundOf(log.blockNumber)
        const byId = countsByRound.get(round) ?? new Map<number, number>()
        byId.set(Number(id), (byId.get(Number(id)) ?? 0) + 1)
        countsByRound.set(round, byId)
        if (round === currentRoundIndex && log.args.voter) {
          votersCurrentRound.add(log.args.voter.toLowerCase())
        }
      }

      const currentRoundCounts = countsByRound.get(currentRoundIndex) ?? new Map<number, number>()
      const previousRoundCounts =
        currentRoundIndex >= 2 ? countsByRound.get(currentRoundIndex - 1) ?? new Map<number, number>() : undefined

      const results: Proposal[] = base.map((p) => ({
        id: p.id,
        description: p.description,
        proposer: p.proposer,
        currentRoundVoteCount: currentRoundCounts.get(p.id) ?? 0,
        blockNumber: p.blockNumber,
        votesByRound: Array.from({ length: currentRoundIndex }, (_, i) => countsByRound.get(i + 1)?.get(p.id) ?? 0),
      }))

      // Somme directe sur countsByRound (pas sur `results`) : un vote GENESIS
      // (id 0, jamais une Proposal ci-dessus) doit quand même compter comme un
      // vote casté au numérateur du taux de participation.
      let totalVotes = 0
      for (const count of currentRoundCounts.values()) totalVotes += count

      let eligibleProposalIds: Set<number> | undefined
      const previousWinningCount = previousWinningCountQuery.data
      if (previousRoundCounts && previousWinningCount !== undefined) {
        const eligible = new Set<number>()
        for (const p of results) {
          if ((previousRoundCounts.get(p.id) ?? 0) === Number(previousWinningCount)) {
            eligible.add(p.id)
          }
        }
        eligibleProposalIds = eligible
      } else {
        eligibleProposalIds = undefined
      }

      const winningCount = winningCountQuery.data
      const tiedLeaderIds = new Set<number>()
      if (winningCount !== undefined) {
        for (const p of results) {
          if (p.currentRoundVoteCount === Number(winningCount)) {
            tiedLeaderIds.add(p.id)
          }
        }
      }

      return {
        proposals: results,
        eligibleProposalIds,
        tiedLeaderIds,
        currentRoundTotalVotes: totalVotes,
        votersCurrentRound,
      }
    },
    [votingAddress, deploymentBlock, previousWinningCountQuery.data, winningCountQuery.data]
  )

  const {
    data: { proposals, eligibleProposalIds, tiedLeaderIds, currentRoundTotalVotes, votersCurrentRound },
    isLoading,
    isError,
    refetch: refetchProposals,
  } = useEventDb<ProposalsData>(initialProposalsData, fetchProposals, (setData) => {
    // Cf. docstring : sans publicClient on ne réinitialise QUE `proposals`,
    // exactement comme le faisait l'ancien fetchProposals — les trois autres
    // champs bundlés restent inchangés.
    setData((prev) => ({ ...prev, proposals: [] }))
  })

  const refetch = () => {
    winningCountQuery.refetch()
    previousWinningCountQuery.refetch()
    refetchProposals()
  }

  return {
    proposals,
    isLoading,
    eligibleProposalIds,
    tiedLeaderIds,
    currentRoundTotalVotes,
    votersCurrentRound,
    isError,
    refetch,
  }
}
