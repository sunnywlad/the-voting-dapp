'use client'

import { useCallback } from "react"
import { getAddress, parseAbiItem, type Address } from "viem"
import { factoryAbi, factoryAddress, factoryDeploymentBlock } from "@/constants"
import { useEventDb, type PublicClient } from "@/hooks/useEventDb"
import { getLogsChunked } from "@/lib/getLogsChunked"

const voterRegisteredEvent = parseAbiItem("event VoterRegistered(address indexed voterAddress)")
const registrationRequestedEvent = parseAbiItem(
  "event RegistrationRequested(address indexed requester, string message)"
)
const votingCreatedEvent = parseAbiItem(
  "event VotingCreated(address indexed voting, address indexed owner, string subject)"
)

export type MyVotingRole = "voter" | "requester" | "owner"

export type MyVoting = {
  address: Address
  subject: string
  // Propriétaire du vote (VotingCreated.owner), pour l'afficher dans la carte.
  // Optionnel : renseigné dès que le log VotingCreated du vote est retrouvé
  // (toujours le cas en pratique, via le scan owned ou le scan des subjects
  // manquants ci-dessous).
  owner?: Address
  // Un même vote peut cumuler plusieurs rôles (ex : créateur ET électeur de
  // son propre vote), d'où un tableau plutôt qu'un rôle unique.
  roles: MyVotingRole[]
}

export type MyVotingsResult = {
  myVotings: MyVoting[]
  isLoading: boolean
  // true si un des trois scans a échoué : `myVotings` garde alors sa dernière
  // valeur connue, jamais remplacée par [] (même principe que
  // useVoters/useRegistrationRequests/useVotings, cf. useEventDb).
  isError: boolean
  refetch: () => void
}

/**
 * Criblage obligatoire des adresses candidates : VoterRegistered et
 * RegistrationRequested sont indexés mais lisibles SANS filtre `address` de
 * contrat (cf. useVoters/useRegistrationRequests), donc n'importe quel
 * contrat peut émettre le même topic avec l'adresse de l'utilisateur en
 * argument indexé (constat vérifié : 8 contrats étrangers sur Sepolia émettent
 * déjà VoterRegistered). Un contrat non issu de VotingFactory est donc écarté
 * ici avant d'être proposé à l'utilisateur, sans quoi "Mes votes" deviendrait
 * une surface d'hameçonnage triviale.
 *
 * multicall3 existe sur Sepolia mais pas sur le réseau hardhat local (cf.
 * commentaire de useVotings sur `publicClient.multicall`) : on retente donc en
 * lectures individuelles si le multicall échoue. Ce sont des readContract, pas
 * des getLogs, donc Promise.all reste correct ici — le rate limit visé par
 * getLogsChunked concerne spécifiquement eth_getLogs.
 */
async function screenIsFromFactory(
  publicClient: PublicClient,
  addresses: Address[]
): Promise<Set<Address>> {
  if (addresses.length === 0) return new Set()

  try {
    const results = await publicClient.multicall({
      contracts: addresses.map((address) => ({
        address: factoryAddress,
        abi: factoryAbi,
        functionName: "isFromFactory",
        args: [address],
      })),
      allowFailure: true,
    })
    return new Set(
      addresses.filter(
        (_, i) => results[i]?.status === "success" && Boolean(results[i]?.result)
      )
    )
  } catch {
    const flags = await Promise.all(
      addresses.map((address) =>
        publicClient
          .readContract({
            address: factoryAddress,
            abi: factoryAbi,
            functionName: "isFromFactory",
            args: [address],
          })
          .then((v) => Boolean(v))
          .catch(() => false)
      )
    )
    return new Set(addresses.filter((_, i) => flags[i]))
  }
}

/**
 * "Mes votes" : tous les votes où l'adresse connectée tient un rôle (électeur
 * enregistré, demandeur d'inscription, ou créateur). Trois scans par topic,
 * SÉQUENTIELS (jamais Promise.all sur des getLogs, cf. getLogsChunked) :
 * - VoterRegistered / RegistrationRequested, SANS filtre address de contrat
 *   (l'event peut être émis par n'importe quel clone, ou par un contrat
 *   étranger — d'où le criblage isFromFactory ci-dessus, obligatoire avant de
 *   faire confiance à ces deux scans) ;
 * - VotingCreated, AVEC address: factoryAddress (la factory est une source de
 *   confiance unique, aucun criblage n'est nécessaire pour ce scan).
 *
 * L'intitulé (`subject`) n'est directement connu que pour les votes créés par
 * l'utilisateur (porté par le log VotingCreated lui-même). Pour un vote où il
 * n'est qu'électeur ou demandeur, l'intitulé est recherché séparément par un
 * getLogs ciblé sur cette seule adresse (même motif qu'utilise VoteRoute pour
 * retrouver le deploymentBlock d'un vote), toujours séquentiellement.
 */
export const useMyVotings = (account: Address | undefined): MyVotingsResult => {
  const fetchMyVotings = useCallback(
    async (publicClient: PublicClient) => {
      if (!account) return []

      const voterLogs = await getLogsChunked(publicClient, {
        event: voterRegisteredEvent,
        args: { voterAddress: account },
        fromBlock: factoryDeploymentBlock,
        toBlock: "latest",
      })

      const requesterLogs = await getLogsChunked(publicClient, {
        event: registrationRequestedEvent,
        args: { requester: account },
        fromBlock: factoryDeploymentBlock,
        toBlock: "latest",
      })

      const ownedLogs = await getLogsChunked(publicClient, {
        address: factoryAddress,
        event: votingCreatedEvent,
        args: { owner: account },
        fromBlock: factoryDeploymentBlock,
        toBlock: "latest",
      })

      // log.address vient tel quel du RPC (souvent en minuscules sur
      // Sepolia), jamais checksummé par viem, alors que log.args.voting est
      // décodé depuis l'ABI et checksummé par viem (cf. checksumAddress dans
      // decodeAbiParameters). Sans normalisation via getAddress ici, la Map
      // byAddress clée sur log.address ne matcherait jamais la distribution
      // des subjects plus bas, clée sur log.args.voting : le subject resterait
      // vide pour tout vote où l'utilisateur n'est qu'électeur ou demandeur
      // (bug constaté en prod). getAddress checksumme systématiquement toute
      // adresse de contrat dès son entrée dans ce hook.
      const candidateAddresses = Array.from(
        new Set([
          ...voterLogs.map((l) => getAddress(l.address)),
          ...requesterLogs.map((l) => getAddress(l.address)),
        ])
      )
      const legit = await screenIsFromFactory(publicClient, candidateAddresses)

      const byAddress = new Map<Address, MyVoting>()
      const addRole = (address: Address, role: MyVotingRole) => {
        const existing = byAddress.get(address)
        if (existing) {
          if (!existing.roles.includes(role)) existing.roles.push(role)
        } else {
          byAddress.set(address, { address, subject: "", owner: undefined, roles: [role] })
        }
      }

      for (const log of voterLogs) {
        const address = getAddress(log.address)
        if (!legit.has(address)) continue
        addRole(address, "voter")
      }
      for (const log of requesterLogs) {
        const address = getAddress(log.address)
        if (!legit.has(address)) continue
        addRole(address, "requester")
      }
      // La factory est déjà la source de confiance : ces adresses n'ont pas
      // besoin de passer par `legit`, et portent leur subject directement.
      const subjectKnown = new Set<Address>()
      for (const log of ownedLogs) {
        if (!log.args.voting) continue
        addRole(log.args.voting, "owner")
        const owned = byAddress.get(log.args.voting)!
        owned.subject = log.args.subject ?? ""
        owned.owner = log.args.owner
        subjectKnown.add(log.args.voting)
      }

      // Intitulé manquant (rôle voter/requester sans être aussi owner) : un
      // seul getLogs pour TOUTES ces adresses à la fois, `args.voting` accepte
      // un tableau pour un argument indexé (cf. LogTopicType dans
      // node_modules/viem/_types/types/contract.d.ts), plutôt qu'un getLogs
      // par vote. Les subjects sont ensuite redistribués via log.args.voting.
      // Toujours un seul appel séquentiel, pas de Promise.all sur des
      // getLogs.
      const missingSubjectAddresses = Array.from(byAddress.values())
        .filter((voting) => !subjectKnown.has(voting.address))
        .map((voting) => voting.address)

      if (missingSubjectAddresses.length > 0) {
        const logs = await getLogsChunked(publicClient, {
          address: factoryAddress,
          event: votingCreatedEvent,
          args: { voting: missingSubjectAddresses },
          fromBlock: factoryDeploymentBlock,
          toBlock: "latest",
        })
        for (const log of logs) {
          if (!log.args.voting) continue
          const voting = byAddress.get(log.args.voting)
          if (voting) {
            voting.subject = log.args.subject ?? ""
            voting.owner = log.args.owner
          }
        }
      }

      return Array.from(byAddress.values())
    },
    [account]
  )

  const { data: myVotings, isLoading, isError, refetch } = useEventDb<MyVoting[]>(
    [],
    fetchMyVotings
  )

  return { myVotings, isLoading, isError, refetch }
}
