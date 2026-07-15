'use client'

import SectionLabel from "@/components/SectionLabel"
import { PALETTE } from "@/lib/palette"

// Les six sections possibles des phases 1-3, jamais plus : DÉPOSER et VOTER
// sont conditionnelles (rôle et phase pour DÉPOSER, rôle et phase pour VOTER),
// les trois autres (propositions, électeurs, recherche) toujours présentes.
// "Gestion des phases" a quitté ce menu : elle se pose désormais dans le
// bandeau (AdminPanel en mode `bandeau`, cf. Voting.tsx), un seul bouton ne
// méritait plus un intitulé de menu à lui seul. Une sélection devenue
// impossible (électeur qui n'en est plus un, phase qui change) ne peut pas
// survivre : Voting.tsx recalcule la sélection effective à chaque rendu, cf.
// son commentaire sur `effectiveSection`.
export type SectionId = "deposit" | "proposals" | "voters" | "search" | "vote" | "tiebreak" | "result"

type SectionMenuProps = {
  selected: SectionId
  onSelect: (id: SectionId) => void
  // Déposer n'a de sens qu'en phase 1 (dépôt des propositions), pas en phase
  // 2 (propositions figées) : Voting.tsx calcule ce booléen (`status === 1 &&
  // isVoter`), le menu ne connaît plus le statut lui-même.
  showDeposit: boolean
  // Voter n'a de sens qu'en phase 3 pour un électeur (`status === 3 &&
  // isVoter`, calculé par Voting.tsx) : même règle que showDeposit.
  showVote: boolean
  // Départage n'a de sens qu'en phase 4, tour MAX_ROUNDS épuisé toujours à
  // égalité, pour l'owner uniquement (`status === 4 && awaitingOwnerTieBreak
  // && isOwner`, calculé par Voting.tsx) : même place de proue que Déposer/Voter,
  // les trois s'excluent (jamais deux vraies à la fois).
  showTieBreak: boolean
  // Résultat n'a de sens qu'en phase 5 (`status === 5`, calculé par
  // Voting.tsx) : dernière étape de proue, mutuellement exclusive des trois
  // précédentes (aucune phase ne recouvre deux de ces quatre statuts).
  showResult: boolean
  proposalsCount: number
  votersCount: number
  // Les propositions déposées par l'utilisateur LUI-MÊME (getVoter), pas celles
  // du vote : c'est ce que l'entrée "Déposer" a à dire. Le plafond de 3 n'y est
  // pas rappelé — il ne se signale qu'une fois atteint, dans le panneau.
  myProposalsCount: number
  // Valeur Kanit de l'entrée « Voter » une fois l'électeur a voté : le numéro de
  // sa proposition (« #2 »), sur le même modèle que le compte des autres
  // entrées. `undefined` tant qu'il n'a pas voté — l'entrée reste alors nue.
  votedLabel?: string
}

type EntryProps = {
  id: SectionId
  label: string
  // Nombre (un compte) ou courte chaîne (« #2 » pour l'entrée Voter) : Kanit
  // porte l'un comme l'autre, ce sont deux informations, jamais un intitulé.
  count?: number | string
  selected: boolean
  onClick: (id: SectionId) => void
}

// L'entrée active se signale par un FILET cyan posé sous elle, jamais par un
// libellé qui changerait d'encre : l'apparence d'un intitulé est la même
// partout sur le site, elle ne se négocie pas écran par écran. Le filet est
// toujours là, transparent quand l'entrée dort, pour que rien ne bouge d'un
// pixel au changement de section.
const Entry = ({ id, label, count, selected, onClick }: EntryProps) => (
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
 */
const SectionMenu = ({
  selected,
  onSelect,
  showDeposit,
  showVote,
  showTieBreak,
  showResult,
  proposalsCount,
  votersCount,
  myProposalsCount,
  votedLabel,
}: SectionMenuProps) => {
  // Cliquer l'entrée déjà active ne referme rien (les phases 1-2 n'ont pas
  // d'état "rien d'ouvert") : elle ramène à l'action principale de la phase.
  // Le défaut suit `showDeposit` puis `showVote` puis `showTieBreak` puis
  // `showResult`, même règle que dans Voting.tsx.
  const defaultId: SectionId = showDeposit
    ? "deposit"
    : showVote
      ? "vote"
      : showTieBreak
        ? "tiebreak"
        : showResult
          ? "result"
          : "proposals"

  const handleClick = (id: SectionId) => {
    onSelect(id === selected ? defaultId : id)
  }

  return (
    <nav className="flex flex-wrap items-baseline gap-x-8 gap-y-2 px-4 font-serif">
      {/* L'entrée d'ACTION de la phase vient toujours en tête (la plus à
          gauche) : « Déposer » en phase 1, « Voter » en phase 3 — les deux
          s'excluent, elles occupent la même place de proue. */}
      {showDeposit && (
        <Entry
          id="deposit"
          label="Déposer"
          count={myProposalsCount}
          selected={selected === "deposit"}
          onClick={handleClick}
        />
      )}
      {showVote && (
        <Entry
          id="vote"
          label="Voter"
          count={votedLabel}
          selected={selected === "vote"}
          onClick={handleClick}
        />
      )}
      {showTieBreak && (
        <Entry
          id="tiebreak"
          label="Départage"
          selected={selected === "tiebreak"}
          onClick={handleClick}
        />
      )}
      {showResult && (
        <Entry
          id="result"
          label="Résultat"
          selected={selected === "result"}
          onClick={handleClick}
        />
      )}
      <Entry
        id="proposals"
        label="Propositions"
        count={proposalsCount}
        selected={selected === "proposals"}
        onClick={handleClick}
      />
      <Entry
        id="voters"
        label="Électeurs"
        count={votersCount}
        selected={selected === "voters"}
        onClick={handleClick}
      />
      <Entry id="search" label="Rechercher" selected={selected === "search"} onClick={handleClick} />
    </nav>
  )
}

export default SectionMenu
