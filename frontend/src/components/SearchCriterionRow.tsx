import type { ReactNode } from "react"
import { Chevron } from "@/components/VoterList"

type SearchCriterionRowProps = {
  label: ReactNode
  input: ReactNode
  onLaunch: () => void
  launchDisabled: boolean
  launchAriaLabel: string
}

/**
 * Une rangée de critère des cartes de recherche (ProposalSearch,
 * VoterSearch) : libellé, champ, triangle de lancement. Rendue en Fragment,
 * PAS en <div> — les trois éléments doivent rester enfants DIRECTS de la
 * grille `grid-cols-[auto_1fr_auto]` de la carte, sans quoi l'auto-placement
 * les jetterait tous dans la première colonne.
 */
const SearchCriterionRow = ({
  label,
  input,
  onLaunch,
  launchDisabled,
  launchAriaLabel,
}: SearchCriterionRowProps) => (
  <>
    <span className="shrink-0 text-sm text-foreground">{label}</span>
    {input}
    <button
      type="button"
      onClick={onLaunch}
      disabled={launchDisabled}
      aria-label={launchAriaLabel}
      className="cursor-pointer p-1 disabled:cursor-default"
    >
      <Chevron open={false} direction="right" />
    </button>
  </>
)

export default SearchCriterionRow
