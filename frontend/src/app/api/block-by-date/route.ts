import { NextRequest, NextResponse } from "next/server"

// Etherscan V2 (multi-chaînes, un seul endpoint pour tout Etherscan) : le
// chainid fait office de sélecteur de réseau, ici Sepolia.
const ETHERSCAN_API_URL = "https://api.etherscan.io/v2/api"
const SEPOLIA_CHAIN_ID = 11155111

type EtherscanBlockResponse = {
  status: string
  message: string
  result: string
}

/**
 * Route handler côté serveur : ETHERSCAN_API_KEY (sans préfixe
 * NEXT_PUBLIC_) ne doit JAMAIS atteindre le bundle client, donc cet appel à
 * Etherscan ne peut se faire que depuis ici, jamais depuis un hook "use
 * client".
 *
 * closest=after pour la borne basse (fromBlock) : on veut le premier bloc
 * A PARTIR de ce timestamp, pour ne rater aucun vote créé pile ce jour-là.
 * closest=before pour la borne haute (toBlock) : le dernier bloc AVANT ce
 * timestamp, plutôt que d'aller chercher au-delà de la période demandée.
 */
async function blockNumberAtTimestamp(
  timestamp: number,
  closest: "before" | "after"
): Promise<bigint> {
  const apiKey = process.env.ETHERSCAN_API_KEY
  if (!apiKey) {
    throw new Error("Clé Etherscan absente côté serveur.")
  }

  const url = new URL(ETHERSCAN_API_URL)
  url.searchParams.set("chainid", String(SEPOLIA_CHAIN_ID))
  url.searchParams.set("module", "block")
  url.searchParams.set("action", "getblocknobytime")
  url.searchParams.set("timestamp", String(timestamp))
  url.searchParams.set("closest", closest)
  url.searchParams.set("apikey", apiKey)

  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`Etherscan a répondu ${res.status}.`)
  }

  const body = (await res.json()) as EtherscanBlockResponse
  if (body.status !== "1") {
    throw new Error(body.result || "Etherscan n'a pas trouvé de bloc pour cette date.")
  }

  return BigInt(body.result)
}

/**
 * GET /api/block-by-date?from=<unix>&to=<unix>
 * Renvoie { fromBlock, toBlock } (en chaînes : un bigint ne se sérialise pas
 * en JSON) pour la plage de blocs correspondant à [from, to]. Le front en
 * déduit ensuite la plage à charger via getLogsChunked (cf. Home.tsx).
 *
 * Deux appels Etherscan SÉQUENTIELS (jamais Promise.all) : le plan gratuit
 * plafonne à 5 requêtes/s, deux appels y restent confortablement, mais on
 * garde le même réflexe séquentiel que getLogsChunked côté RPC.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const fromParam = searchParams.get("from")
  const toParam = searchParams.get("to")

  const fromTimestamp = fromParam !== null ? Number(fromParam) : NaN
  const toTimestamp = toParam !== null ? Number(toParam) : NaN

  if (!Number.isFinite(fromTimestamp) || !Number.isFinite(toTimestamp)) {
    return NextResponse.json({ error: "Dates invalides." }, { status: 400 })
  }
  if (fromTimestamp > toTimestamp) {
    return NextResponse.json(
      { error: "La date de début doit précéder la date de fin." },
      { status: 400 }
    )
  }

  // Aucune borne ne peut vivre dans le futur : Etherscan refuse un timestamp
  // postérieur au dernier bloc miné ("Block timestamp too far in the future")
  // et l'appel entier échoue. Or chercher AUJOURD'HUI demande précisément le
  // bloc de ce soir 23 h 59, qui n'existe pas encore — le cas le plus banal
  // était donc le seul à casser. On rabat la borne haute sur l'instant présent.
  const now = Math.floor(Date.now() / 1000)
  if (fromTimestamp > now) {
    return NextResponse.json(
      { error: "Cette date est encore à venir : aucun bloc n'y a été miné." },
      { status: 400 }
    )
  }
  const cappedTo = Math.min(toTimestamp, now)

  try {
    const fromBlock = await blockNumberAtTimestamp(fromTimestamp, "after")
    const toBlock = await blockNumberAtTimestamp(cappedTo, "before")

    return NextResponse.json({
      fromBlock: fromBlock.toString(),
      toBlock: toBlock.toString(),
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erreur Etherscan inconnue."
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
