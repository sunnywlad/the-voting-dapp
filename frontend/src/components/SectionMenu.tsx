'use client'

import SectionLabel from "@/components/SectionLabel"
import { PALETTE } from "@/lib/palette"

// Les sections possibles des phases 0-5 : DÉPOSER et VOTER sont conditionnelles
// (rôle et phase pour DÉPOSER, rôle et phase pour VOTER), ÉLECTEURS et
// RECHERCHER toujours présentes. PROPOSITIONS ne l'est qu'à partir de la
// phase 1 (`showProposals`, cf. Voting.tsx) : la phase 0 n'a encore aucune
// proposition, l'entrée disparaît alors entièrement. AJOUTER et DEMANDER
// (phase 0 seulement) occupent la même place de proue que Déposer/Voter — ils
// s'excluent tous les cinq entre eux (jamais deux vraies à la fois : ce sont
// les cinq actions "de tête" successives des phases 0 à 3). DEMANDES (phase 0,
// owner) rejoint les sections à information, juste après Électeurs.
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
  // Ajouter (owner, phase 0 seulement, `status === 0 && isOwner`) : même place
  // de proue que Déposer/Voter/Départage/Résultat, mutuellement exclusive
  // d'elles (aucune phase ne recouvre deux de ces cinq statuts).
  showAddVoter: boolean
  // Demander (connecté ni owner ni électeur, phase 0 seulement, `status === 0
  // && !isOwner && !isVoter`) : même place de proue, exclusive de showAddVoter
  // (un connecté est owner ou ne l'est pas, jamais les deux à la fois côté
  // affichage de cette entrée).
  showRequest: boolean
  // Demandes (owner, phase 0 seulement) : section à INFORMATION comme
  // Électeurs/Rechercher, pas une action de tête — posée juste après
  // Électeurs, jamais en proue.
  showRequests: boolean
  // Propositions n'existe qu'à partir de la phase 1 (aucune proposition
  // possible en phase 0, RegisteringVoters) : Voting.tsx calcule ce booléen
  // (`status !== 0`, ou plus précisément `isMenuLayout`), le menu ne connaît
  // plus le statut lui-même.
  showProposals: boolean
  proposalsCount: number
  votersCount: number
  // Nombre de demandes d'enregistrement EN ATTENTE (demandes moins électeurs
  // déjà enregistrés, cf. RegistrationRequests) : ne sert que showRequests.
  requestsCount?: number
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
  showAddVoter,
  showRequest,
  showRequests,
  showProposals,
  proposalsCount,
  votersCount,
  requestsCount,
  myProposalsCount,
  votedLabel,
}: SectionMenuProps) => {
  // Cliquer l'entrée déjà active ne referme rien (aucune phase n'a d'état
  // "rien d'ouvert") : elle ramène à l'action principale de la phase. Le
  // défaut suit `showDeposit` puis `showVote` puis `showTieBreak` puis
  // `showResult` puis `showAddVoter` puis `showRequest`, même règle que dans
  // Voting.tsx. Si aucune des six n'est vraie (électeur non-owner en phase 0,
  // ou aucune proposition en phase 0), on retombe sur Propositions quand elle
  // existe, sinon sur Électeurs (seule section à information qui reste).
  const defaultId: SectionId = showDeposit
    ? "deposit"
    : showVote
      ? "vote"
      : showTieBreak
        ? "tiebreak"
        : showResult
          ? "result"
          : showAddVoter
            ? "addvoter"
            : showRequest
              ? "request"
              : showProposals
                ? "proposals"
                : "voters"

  const handleClick = (id: SectionId) => {
    onSelect(id === selected ? defaultId : id)
  }

  return (
    <nav className="flex flex-wrap items-baseline gap-x-8 gap-y-2 px-4 font-serif">
      {/* L'entrée d'ACTION de la phase vient toujours en tête (la plus à
          gauche) : « Ajouter »/« Demander » en phase 0, « Déposer » en phase 1,
          « Voter » en phase 3 — les cinq s'excluent, elles occupent la même
          place de proue. */}
      {showAddVoter && (
        <Entry
          id="addvoter"
          label="Ajouter"
          selected={selected === "addvoter"}
          onClick={handleClick}
        />
      )}
      {showRequest && (
        <Entry
          id="request"
          label="Demander"
          selected={selected === "request"}
          onClick={handleClick}
        />
      )}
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
      {showProposals && (
        <Entry
          id="proposals"
          label="Propositions"
          count={proposalsCount}
          selected={selected === "proposals"}
          onClick={handleClick}
        />
      )}
      <Entry
        id="voters"
        label="Électeurs"
        count={votersCount}
        selected={selected === "voters"}
        onClick={handleClick}
      />
      {showRequests && (
        <Entry
          id="requests"
          label="Demandes"
          count={requestsCount}
          selected={selected === "requests"}
          onClick={handleClick}
        />
      )}
      <Entry id="search" label="Rechercher" selected={selected === "search"} onClick={handleClick} />
    </nav>
  )
}

export default SectionMenu
