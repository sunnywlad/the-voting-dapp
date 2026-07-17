'use client'

import SectionLabel from "@/components/SectionLabel"
import { PALETTE } from "@/lib/palette"

export type MenuEntryProps<Id extends string> = {
  id: Id
  label: string
  // Nombre (un compte) ou courte chaîne (« #2 » pour l'entrée Voter) : Kanit
  // porte l'un comme l'autre, ce sont deux informations, jamais un intitulé.
  count?: number | string
  selected: boolean
  onClick: (id: Id) => void
}

// L'entrée active se signale par un FILET cyan posé sous elle, jamais par un
// libellé qui changerait d'encre : l'apparence d'un intitulé est la même
// partout sur le site, elle ne se négocie pas écran par écran. Le filet est
// toujours là, transparent quand l'entrée dort, pour que rien ne bouge d'un
// pixel au changement de section. Partagé par SectionMenu (compte éventuel) et
// Home (jamais de compte, cf. son point d'usage).
export function MenuEntry<Id extends string>({ id, label, count, selected, onClick }: MenuEntryProps<Id>) {
  return (
    <button
      type="button"
      onClick={() => onClick(id)}
      aria-current={selected ? "page" : undefined}
      className="flex cursor-pointer items-baseline gap-2 border-b-2 pb-1"
      style={{ borderColor: selected ? PALETTE.cyan : "transparent" }}
    >
      <SectionLabel>{label}</SectionLabel>
      {/* Kanit ne touche jamais un intitulé : il ne porte ici que le COMPTE, qui
          est une information. */}
      {count !== undefined && <span className="value-kanit">{count}</span>}
    </button>
  )
}

export default MenuEntry
