'use client'

import { useCallback, useMemo } from "react"
import { getAddress, parseAbiItem, type Address } from "viem"
import { useEventDb, type PublicClient } from "@/hooks/useEventDb"
import { getLogsChunked } from "@/lib/getLogsChunked"

// `indexed` est obligatoire ici, et n'est pas décoratif : le contrat durci
// déclare `VoterRegistered(address indexed voterAddress)`, donc l'adresse voyage
// dans topics[1], pas dans data. Une signature sans `indexed` produit pourtant le
// MÊME topic0 (le hash ignore le mot-clé), si bien que getLogs ramène quand même
// les logs — mais viem cherche alors l'adresse dans un `data` vide, échoue à la
// décoder et, en mode non strict, renvoie `args.voterAddress === undefined`.
// Le filtre en aval jetait donc silencieusement tous les électeurs.
const voterRegisteredEvent = parseAbiItem("event VoterRegistered(address indexed voterAddress)")

export type VoterEntry = { address: Address; blockNumber: bigint }

type VotersData = { entries: VoterEntry[] }

export type VotersResult = {
  voters: Address[]
  entries: VoterEntry[]
  isLoading: boolean
  // true si le dernier getLogs a échoué : `voters` garde alors sa dernière
  // valeur connue, jamais remplacée par [], pour ne pas confondre "la lecture
  // a échoué" avec "il n'y a aucun électeur" (deux affirmations distinctes).
  isError: boolean
  refetch: () => void
}

const INITIAL_DATA: VotersData = { entries: [] }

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
 *
 * Extension pour la chaîne d'inscription (RegistrationChain) : chaque entrée
 * porte aussi son blockNumber, qui étiquette son maillon dans la chaîne.
 * `voters` reste dérivé pour ne rien casser chez
 * VoteDashboard/RegistrationRequests/VoterList, qui ne consomment que ça.
 *
 * Piège adresses (vérifié en production sur ce projet) : viem restitue
 * `log.address` tel quel depuis le RPC (en minuscules sur Sepolia), mais
 * CHECKSUME systématiquement les adresses décodées depuis l'ABI
 * (`log.args.*`, cf. node_modules/viem/_types/utils/abi/decodeEventLog.d.ts,
 * qui passe par `getAddress` en interne pour tout paramètre de type
 * `address`). Comme voterAddress vient de args, il est déjà checksumé ici ;
 * on repasse quand même par `getAddress` en entrée de hook pour ne jamais
 * dépendre de ce détail d'implémentation, et toute comparaison en aval doit
 * lowercaser les deux côtés (cf. RegistrationRequests.tsx déjà).
 */
export const useVoters = (votingAddress: Address, deploymentBlock: bigint): VotersResult => {
  const fetchVoters = useCallback(
    async (publicClient: PublicClient): Promise<VotersData> => {
      const latestBlock = await publicClient.getBlockNumber()
      const logs = await getLogsChunked(publicClient, {
        address: votingAddress,
        event: voterRegisteredEvent,
        fromBlock: deploymentBlock,
        toBlock: latestBlock,
      })

      const entries = logs
        .filter((log) => Boolean(log.args.voterAddress))
        .map((log) => ({
          address: getAddress(log.args.voterAddress as Address),
          blockNumber: log.blockNumber,
        }))

      return { entries }
    },
    [votingAddress, deploymentBlock]
  )

  const { data, isLoading, isError, refetch } = useEventDb<VotersData>(INITIAL_DATA, fetchVoters)

  const voters = useMemo(() => data.entries.map((e) => e.address), [data.entries])

  return { voters, entries: data.entries, isLoading, isError, refetch }
}
