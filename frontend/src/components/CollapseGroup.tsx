'use client'

import { createContext, useContext, useState, type ReactNode } from "react"

// L'accordéon est une propriété du GROUPE, pas d'une carte isolée : aucune
// carte ne peut, à elle seule, savoir qu'une autre est ouverte ni la
// refermer. L'état "quel id est ouvert" est donc levé jusqu'ici, dans un
// contexte partagé par toutes les cartes de la page, plutôt que dupliqué en
// un `useState(false)` local à chacune.
type CollapseContextValue = {
  openId: string | undefined
  setOpenId: (id: string | undefined) => void
}

const CollapseContext = createContext<CollapseContextValue | undefined>(undefined)

export const CollapseGroup = ({ children }: { children: ReactNode }) => {
  const [openId, setOpenId] = useState<string | undefined>(undefined)
  return <CollapseContext.Provider value={{ openId, setOpenId }}>{children}</CollapseContext.Provider>
}

/**
 * Une carte n'ouvre jamais qu'elle-même : `toggle` referme si `id` était déjà
 * l'ouvert, sinon impose `id` comme seul ouvert (ce qui referme au passage
 * quiconque l'était). Aucun état "rien d'ouvert" n'est un cas d'erreur, c'est
 * l'état initial du groupe.
 *
 * Hors Provider (usage standalone d'une carte, ex. Storybook, test isolé), on
 * retombe sur un état purement LOCAL plutôt que de planter ou de rendre le
 * bouton muet : les deux paires de hooks sont appelées sans condition (règle
 * des hooks), seul le CHOIX de la paire à retourner dépend du contexte.
 */
export const useCollapse = (id: string) => {
  const ctx = useContext(CollapseContext)
  const [localOpen, setLocalOpen] = useState(false)

  if (ctx) {
    const { openId, setOpenId } = ctx
    return {
      expanded: openId === id,
      toggle: () => setOpenId(openId === id ? undefined : id),
    }
  }

  return {
    expanded: localOpen,
    toggle: () => setLocalOpen((v) => !v),
  }
}
