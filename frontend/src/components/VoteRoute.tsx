'use client'

import { useEffect, useState } from "react"
import { usePublicClient, useReadContract } from "wagmi"
import { isAddress, parseAbiItem, type Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import Voting from "@/components/Voting"
import { factoryAbi, factoryAddress, factoryDeploymentBlock } from "@/constants"
import { getLogsChunked } from "@/lib/getLogsChunked"

const votingCreatedEvent = parseAbiItem(
  "event VotingCreated(address indexed voting, address indexed owner, string subject)"
)

type VoteRouteProps = {
  addressParam: string
}

const ErrorCard = () => (
  <Card className="mx-auto mt-16 max-w-md">
    <CardHeader>
      <CardTitle>Vote introuvable</CardTitle>
      <CardDescription>
        Ce vote n&apos;existe pas ou n&apos;a pas été créé par la plateforme.
      </CardDescription>
    </CardHeader>
  </Card>
)

const LoadingCard = () => (
  <Card className="mx-auto mt-16 max-w-md animate-pulse">
    <CardHeader>
      <CardTitle>Chargement…</CardTitle>
    </CardHeader>
  </Card>
)

/**
 * Garde-fou de la route /vote/[address] : un paramètre d'URL est une chaîne
 * quelconque tapée par n'importe qui, jamais une adresse de vote de
 * confiance par défaut (cf. isFromFactory côté VotingFactory). Deux
 * vérifications avant de monter Voting :
 * 1. isAddress(addressParam) — rejette toute chaîne qui n'est même pas le
 *    format d'une adresse ;
 * 2. factory.isFromFactory(address) — rejette toute adresse valide mais qui
 *    n'a pas été déployée par CETTE factory (EOA, contrat quelconque, ou même
 *    un Voting légitime mais déployé ailleurs).
 * Le deploymentBlock de CE vote (pas celui de la factory) vient ensuite du
 * blockNumber de son propre log VotingCreated, retrouvé par un getLogs
 * filtré sur l'argument indexé `voting`, un seul log possible par adresse de
 * clone, une adresse ne pouvant être déployée qu'une seule fois.
 */
const VoteRoute = ({ addressParam }: VoteRouteProps) => {
  const publicClient = usePublicClient()
  const valid = isAddress(addressParam)
  const votingAddress = valid ? (addressParam as Address) : undefined

  const isFromFactoryQuery = useReadContract({
    address: factoryAddress,
    abi: factoryAbi,
    functionName: "isFromFactory",
    args: votingAddress ? [votingAddress] : undefined,
    query: { enabled: Boolean(votingAddress) },
  })

  const [deploymentBlock, setDeploymentBlock] = useState<bigint | undefined>(undefined)
  // Intitulé du vote, lu sur ce MÊME log VotingCreated que deploymentBlock :
  // aucun appel RPC supplémentaire, juste un champ de plus décodé au passage.
  const [subject, setSubject] = useState<string>("")
  const [blockLookupFailed, setBlockLookupFailed] = useState(false)

  useEffect(() => {
    if (!publicClient || !votingAddress || isFromFactoryQuery.data !== true) return
    let cancelled = false

    getLogsChunked(publicClient, {
      address: factoryAddress,
      event: votingCreatedEvent,
      args: { voting: votingAddress },
      fromBlock: factoryDeploymentBlock,
      toBlock: "latest",
    })
      .then((logs) => {
        if (cancelled) return
        const block = logs[0]?.blockNumber
        if (block === null || block === undefined) {
          setBlockLookupFailed(true)
        } else {
          setDeploymentBlock(block)
          setSubject(logs[0]?.args.subject ?? "")
        }
      })
      .catch(() => {
        if (!cancelled) setBlockLookupFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [publicClient, votingAddress, isFromFactoryQuery.data])

  if (!valid || !votingAddress) return <ErrorCard />
  if (isFromFactoryQuery.isLoading) return <LoadingCard />
  if (isFromFactoryQuery.isError || isFromFactoryQuery.data !== true) return <ErrorCard />
  if (blockLookupFailed) return <ErrorCard />
  if (deploymentBlock === undefined) return <LoadingCard />

  return (
    <Voting
      votingAddress={votingAddress}
      deploymentBlock={deploymentBlock}
      subject={subject}
    />
  )
}

export default VoteRoute
