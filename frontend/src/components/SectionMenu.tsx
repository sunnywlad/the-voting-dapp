'use client'

import MenuEntry from "@/components/MenuEntry"

// Les sections possibles des phases 0-5 : DÉPOSER et VOTER sont conditionnelles
// (rôle et phase pour DÉPOSER, rôle et phase pour VOTER), ÉLECTEURS et
// RECHERCHER toujours présentes. PROPOSITIONS ne l'est qu'à partir de la
// phase 1 (la phase 0 n'a encore aucune proposition, l'entrée disparaît alors
// entièrement). AJOUTER et DEMANDER (phase 0 seulement) occupent la même
// place de proue que Déposer/Voter — ils s'excluent tous les cinq entre eux
// (jamais deux vraies à la fois : ce sont les cinq actions "de tête"
// successives des phases 0 à 3). DEMANDES (phase 0, owner) rejoint les
// sections à information, juste après Électeurs. Toutes ces conditions
// vivent désormais sur `SectionEntry.visible`, construit par Voting.tsx à
// partir de ses booléens `can*` — ce fichier ne les recalcule plus.
// "Gestion des phases" a quitté ce menu : elle se pose désormais dans le
// bandeau (AdminPanel en mode `bandeau`, cf. Voting.tsx), un seul bouton ne
// méritait plus un intitulé de menu à lui seul. Une sélection devenue
// impossible (électeur qui n'en est plus un, phase qui change) ne peut pas
// survivre : Voting.tsx recalcule la sélection effective à chaque rendu, cf.
// son commentaire sur `effectiveSection`.
export type SectionId =
  | "deposit"
  | "proposals"
  | "voters"
  | "search"
  | "vote"
  | "tiebreak"
  | "result"
  | "addvoter"
  | "request"
  | "requests"

// Une entrée de menu : Voting.tsx construit le tableau ORDONNÉ de ces entrées
// (ordre d'affichage = ordre du tableau), ce composant ne fait plus que le
// filtrer sur `visible` et le rendre. Pourquoi chaque section n'a de sens que
// dans telle phase/tel rôle est documenté sur les booléens `can*` de
// Voting.tsx (`canDeposit`, `canVote`, etc.) qui nourrissent `visible` ici —
// ce fichier n'a plus à le répéter prop par prop.
export type SectionEntry = {
  id: SectionId
  label: string
  visible: boolean
  // Nombre (un compte) ou courte chaîne (« #2 » pour l'entrée Voter) : Kanit
  // porte l'un comme l'autre, ce sont deux informations, jamais un intitulé.
  count?: number | string
}

type SectionMenuProps = {
  // Entrées déjà filtrées sur `visible` par Voting.tsx (cf. son commentaire
  // au point d'appel) — ce composant les rend dans l'ordre reçu, sans
  // recalculer aucune condition de visibilité.
  sections: SectionEntry[]
  selected: SectionId
  // Défaut de la phase courante, calculé par Voting.tsx à partir du MÊME
  // tableau `sections` (première entrée visible, "requests"/"search"
  // exclus) : ce composant n'a plus à reproduire cette cascade, il se
  // contente d'y revenir au clic sur l'entrée déjà active.
  defaultId: SectionId
  onSelect: (id: SectionId) => void
}

/**
 * Menu horizontal des phases 1-3 : remplace la pile de cartes repliables par une
 * sélection UNIQUE, portée ici plutôt que par CollapseGroup (qui reste
 * l'accordéon des autres phases). Posé par Voting.tsx comme second rang du
 * bandeau (même `<div>` grid, `lg:col-span-2`) : aucune bordure, aucune ombre
 * entre les deux rangs, ils forment un seul bloc — seule l'arête `border-t` du
 * haut du bandeau reste marquée.
 *
 * Pas de triangle ici : le triangle est réservé au LANCEMENT d'une recherche
 * (ProposalSearch/VoterSearch), jamais à la navigation.
 *
 * L'ordre d'affichage (l'entrée d'ACTION de la phase toujours en tête —
 * « Ajouter »/« Demander » en phase 0, « Déposer » en phase 1, « Voter » en
 * phase 3, etc., puis Propositions, Électeurs, Demandes, Rechercher) vit
 * désormais dans le tableau `sections` construit par Voting.tsx : ce
 * composant se contente de le parcourir dans l'ordre reçu.
 */
const SectionMenu = ({ sections, selected, defaultId, onSelect }: SectionMenuProps) => {
  // Cliquer l'entrée déjà active ne referme rien (aucune phase n'a d'état
  // "rien d'ouvert") : elle ramène à l'action principale de la phase,
  // `defaultId`, calculé par Voting.tsx à partir du même tableau `sections`.
  const handleClick = (id: SectionId) => {
    onSelect(id === selected ? defaultId : id)
  }

  return (
    <nav className="flex flex-wrap items-baseline gap-x-8 gap-y-2 px-4 font-serif">
      {sections.map((section) => (
        <MenuEntry
          key={section.id}
          id={section.id}
          label={section.label}
          count={section.count}
          selected={selected === section.id}
          onClick={handleClick}
        />
      ))}
    </nav>
  )
}

export default SectionMenu
