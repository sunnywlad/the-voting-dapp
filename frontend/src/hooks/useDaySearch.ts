import { useState } from "react"
import { fetchBlockRange, type BlockRange } from "@/lib/blockByDate"

/**
 * Recherche « date d'ajout » commune à ProposalSearch et VoterSearch : un
 * unique jour choisi (`day`), borné dans le fuseau LOCAL de l'utilisateur
 * (minuit à minuit), pas en UTC — il cherche « le 14 juillet » tel qu'il l'a
 * vécu, et un ajout de 23 h heure de Paris ne doit pas basculer au
 * lendemain. `search` traduit ce jour en plage de blocs via
 * /api/block-by-date (fetchBlockRange), le seul aller-retour réseau des deux
 * composants.
 */
export const useDaySearch = () => {
  const [day, setDay] = useState("")
  const [range, setRange] = useState<BlockRange | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [isSearching, setIsSearching] = useState(false)

  const search = async () => {
    if (!day) return
    setIsSearching(true)
    setError(undefined)
    setRange(undefined)
    try {
      const start = new Date(`${day}T00:00:00`)
      const end = new Date(`${day}T23:59:59`)
      const fromTimestamp = Math.floor(start.getTime() / 1000)
      const toTimestamp = Math.floor(end.getTime() / 1000)
      const body = await fetchBlockRange(fromTimestamp, toTimestamp)
      setRange(body)
    } catch (err) {
      // Une date postérieure au dernier bloc miné n'existe pas encore pour
      // Etherscan, qui répond en erreur : on le dit plutôt que de laisser
      // croire à une absence de résultats.
      setError(err instanceof Error ? err.message : "La recherche a échoué.")
    } finally {
      setIsSearching(false)
    }
  }

  return { day, setDay, range, error, isSearching, search }
}
