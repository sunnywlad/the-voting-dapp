import type { AbiEvent } from "abitype"
import type { GetLogsParameters, GetLogsReturnType } from "viem"
import type { PublicClient } from "@/hooks/useEventDb"

// eth_getLogs, chez le fournisseur RPC utilisé ici (Infura, plan gratuit),
// plafonne une requête à 10 000 blocs d'écart entre fromBlock et toBlock :
// au-delà, l'appel échoue. On découpe donc en tranches d'au plus
// MAX_BLOCK_RANGE blocs d'écart (soit MAX_BLOCK_RANGE + 1 blocs inclusifs par
// tranche, sous le plafond avec une marge).
const MAX_BLOCK_RANGE = BigInt(10_000)

type ChunkedGetLogsParameters<abiEvent extends AbiEvent | undefined> = GetLogsParameters<abiEvent> & {
  fromBlock: bigint
  toBlock?: bigint | "latest"
}

/**
 * Équivalent de publicClient.getLogs, mais découpé en tranches d'au plus
 * MAX_BLOCK_RANGE blocs pour rester sous le plafond de plage du fournisseur
 * RPC (cf. commentaire ci-dessus). toBlock: "latest" (ou absent) est résolu
 * une seule fois via getBlockNumber, puis chaque tranche est bornée à ce
 * numéro de bloc figé — deux appels ne verront donc jamais des "latest"
 * différents.
 *
 * Les tranches s'enchaînent SÉQUENTIELLEMENT (jamais Promise.all) : le rate
 * limit du fournisseur (moins de 2 requêtes eth_getLogs par seconde) a déjà
 * produit un 429 sur trois getLogs simultanés.
 */
export async function getLogsChunked<abiEvent extends AbiEvent | undefined = undefined>(
  publicClient: PublicClient,
  params: ChunkedGetLogsParameters<abiEvent>
): Promise<GetLogsReturnType<abiEvent>> {
  const { fromBlock, toBlock: toBlockParam, ...rest } = params

  const toBlock =
    toBlockParam === undefined || toBlockParam === "latest"
      ? await publicClient.getBlockNumber()
      : toBlockParam

  const logs: GetLogsReturnType<abiEvent> = []

  for (let start = fromBlock; start <= toBlock; start += MAX_BLOCK_RANGE + BigInt(1)) {
    const end = start + MAX_BLOCK_RANGE < toBlock ? start + MAX_BLOCK_RANGE : toBlock
    const chunk = await publicClient.getLogs({
      ...rest,
      fromBlock: start,
      toBlock: end,
    } as GetLogsParameters<abiEvent>)
    logs.push(...(chunk as GetLogsReturnType<abiEvent>))
  }

  return logs
}
