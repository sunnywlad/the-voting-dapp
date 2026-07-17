export type BlockRange = { fromBlock: string; toBlock: string }

/**
 * Pont date → bloc, factorisé : Home.tsx, ProposalSearch et VoterSearch
 * appelaient chacun /api/block-by-date avec le même couple fetch/parse. La
 * clé Etherscan vit côté serveur (cf. le route handler) et n'a pas
 * d'allowlist d'origine, elle ne peut donc pas descendre dans le bundle —
 * d'où ce seul pont, partagé plutôt que dupliqué trois fois.
 */
export async function fetchBlockRange(
  fromTimestamp: number,
  toTimestamp: number
): Promise<BlockRange> {
  const params = new URLSearchParams({
    from: String(fromTimestamp),
    to: String(toTimestamp),
  })
  const res = await fetch(`/api/block-by-date?${params}`)
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body.error ?? "La recherche a échoué.")
  }
  return body as BlockRange
}
