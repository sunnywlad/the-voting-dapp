'use client'

import { PALETTE } from "@/lib/palette"

type CyanCheckboxProps = {
  id: string
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

// Case à cocher bordée cyan, partagée par Home (case « terminé ») et
// VoterSearch (case « a voté au dernier tour ») : span bordé PALETTE.cyan
// autour de l'input, label cliquable à côté.
const CyanCheckbox = ({ id, label, checked, onChange }: CyanCheckboxProps) => (
  <div className="flex items-center gap-2">
    <span
      className="inline-flex items-center rounded-sm"
      style={{ border: `1px solid ${PALETTE.cyan}` }}
    >
      <input
        type="checkbox"
        id={id}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ accentColor: PALETTE.cyan }}
      />
    </span>
    <label htmlFor={id} className="cursor-pointer text-sm text-foreground">
      {label}
    </label>
  </div>
)

export default CyanCheckbox
