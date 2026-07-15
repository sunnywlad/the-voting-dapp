'use client'

import { useState } from "react"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { Address } from "viem"
import RetryAlert from "@/components/RetryAlert"
import SectionLabel from "@/components/SectionLabel"
import { useCollapse } from "@/components/CollapseGroup"
import { useVoterDetails } from "@/hooks/useVoterDetails"
import type { VoterEntry } from "@/hooks/useVoters"
import { shortAddress } from "@/lib/utils"
import { PALETTE } from "@/lib/palette"

// Chevron cyan, le même dessin partout : il replie/déplie, il pointe vers le
// bas au repos et vers le haut une fois ouvert. Il emprunte le cyan de la
// palette, celui-là même que porte la bordure du bouton Reown.
// Sa TAILLE porte la hiérarchie : grand sur la carte, plus petit sur chaque
// ligne d'électeur, qui lui est subordonnée.
export const Chevron = ({
  open,
  size = 16,
  direction = "down",
}: {
  open: boolean
  size?: number
  // "right"/"left" : le même triangle couché, pour une action qui pousse dans
  // cette direction (lancer une recherche, tendre au détail, étendre la colonne
  // vers la gauche) plutôt qu'une qui déplie vers le bas.
  direction?: "down" | "right" | "left"
}) => {
  const horizontal = direction === "right" || direction === "left"
  return (
    // Le triangle couché est DESSINÉ couché, jamais obtenu par rotation : une
    // rotation laisserait la boîte de 16 × 10, la forme n'y occuperait que 10 px
    // de large, centrés, et son arête ne tomberait pas au même endroit que celle
    // des triangles verticaux.
    <svg
      width={horizontal ? (size * 10) / 16 : size}
      height={horizontal ? size : (size * 10) / 16}
      viewBox={horizontal ? "0 0 10 16" : "0 0 16 10"}
      aria-hidden
      className="shrink-0 transition-transform duration-200"
      style={{ transform: direction === "down" && open ? "rotate(180deg)" : undefined }}
    >
      <path
        d={
          direction === "right"
            ? "M0 0 L10 8 L0 16 Z"
            : direction === "left"
              ? "M10 0 L0 8 L10 16 Z"
              : "M0 0 L16 0 L8 10 Z"
        }
        fill={PALETTE.cyan}
      />
    </svg>
  )
}

// Miroir de la constante MAX_PROPOSALS_PER_VOTER du contrat (voting.sol) :
// pas de hook dédié pour une seule constante immuable, donc dupliquée ici
// plutôt que d'ajouter un appel réseau pour une valeur qui ne change jamais.
const MAX_PROPOSALS_PER_VOTER = 3

type VoterListProps = {
  votingAddress: Address
  currentRound: number | undefined
  // Les entrées, pas les seules adresses : chaque ligne affiche aussi le bloc
  // dans lequel l'électeur a été ajouté (il voyage déjà avec le log, aucun
  // appel RPC supplémentaire).
  entries: VoterEntry[]
  isLoading: boolean
  isError: boolean
  refetch: () => void
  // Mode panneau (phase 1, cf. SectionMenu) : le menu porte déjà le nom et le
  // compte de la section, la carte ne doit donc plus les répéter — pas
  // d'en-tête du tout, et le corps toujours visible.
  panel?: boolean
  // Grille multi-colonnes (plein écran, cf. Voting) : densifie la liste pour
  // voir un maximum d'électeurs d'un coup. Seules les RANGÉES passent en grille.
  multiColumn?: boolean
  // Ids des propositions déposées par électeur (clé = proposer.toLowerCase()) :
  // sert à lister ces ids dans le détail déplié de chaque ligne (cf. VoterRow).
  // Construit par Voting.tsx depuis proposalsQuery.proposals.
  depositIdsByProposer?: Map<string, number[]>
}

export type VoterRowProps = {
  votingAddress: Address
  currentRound: number | undefined
  entry: VoterEntry
  isSelected: boolean
  onToggle: () => void
  depositIdsByProposer?: Map<string, number[]>
}

/**
 * Une ligne d'électeur, dépliable au clic pour afficher son détail lu via
 * getVoter (useVoterDetails). Le hook n'est appelé qu'ici, une fois par
 * ligne dépliée, jamais pour l'ensemble de la liste : pas de N appels
 * simultanés au montage.
 */
export const VoterRow = ({
  votingAddress,
  currentRound,
  entry,
  isSelected,
  onToggle,
  depositIdsByProposer,
}: VoterRowProps) => {
  const voter = entry.address
  const depositedIds = depositIdsByProposer?.get(voter.toLowerCase())
  const { details, isReadable, isDenied, isLoading } = useVoterDetails(
    votingAddress,
    isSelected ? voter : undefined
  )

  // Sémantique du vote : hasVoted (dérivé par le contrat du tour courant)
  // prime toujours. votedProposalId n'est JAMAIS réinitialisé entre les
  // tours de départage, donc à partir du tour 2 un id non nul avec
  // hasVoted === false signale un vote du tour PRÉCÉDENT, resté en storage
  // par conception (cf. natspec de Voter dans voting.sol) : on l'affiche
  // comme tel plutôt que de le cacher.
  // Ambiguïté résiduelle acceptée : un électeur qui n'a jamais voté lit
  // aussi votedProposalId === 0. GENESIS (id 0) n'a pas de bouton de vote
  // dans l'UI, donc un vrai vote pour l'id 0 ne peut pas survenir : ce cas
  // est donc sans ambiguïté en pratique.
  const voteStateLabel = (() => {
    if (!details) return undefined
    if (details.hasVoted) return `A voté pour la proposition #${details.votedProposalId}`
    if (currentRound !== undefined && currentRound >= 2 && details.votedProposalId !== 0) {
      return `A voté pour la proposition #${details.votedProposalId} au tour précédent`
    }
    return "N'a pas voté"
  })()

  return (
    <div
      className="flex flex-col gap-2 rounded-lg border p-3"
      style={{ borderColor: PALETTE.cyan }}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
      >
        <span className="font-mono text-sm">{shortAddress(voter)}</span>
        <Chevron open={isSelected} size={11} />
      </button>
      {isSelected && (
        <div className="text-sm">
          {/* Easter egg : le chat, plus petit dans le détail d'une ligne. */}
          {isLoading && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/cash-cat.jpeg" alt="Chargement…" width={44} height={44} className="mx-auto block" />
          )}
          {isDenied && (
            <Alert>
              <AlertDescription>
                Seuls les électeurs peuvent consulter le détail d&apos;un électeur.
              </AlertDescription>
            </Alert>
          )}
          {/* Le détail d'un électeur n'est QUE de la valeur (bloc, comptes, état
              du vote) : Kanit, comme la phase et le rôle du bandeau. */}
          {!isLoading && isReadable && details && (
            <div className="value-kanit flex flex-col gap-1 text-muted-foreground">
              <span>Ajouté au bloc #{entry.blockNumber.toString()}</span>
              <span>
                Propositions déposées : {details.proposalsCount} / {MAX_PROPOSALS_PER_VOTER}
              </span>
              {depositedIds && depositedIds.length > 0 && (
                <span>Propositions : {depositedIds.map((id) => `#${id}`).join(", ")}</span>
              )}
              <span>{voteStateLabel}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Liste des électeurs enregistrés (events VoterRegistered), visible par
 * n'importe quel connecté : getLogs ne porte pas onlyVoters, pas de piège de
 * lecture pour la liste elle-même. Chaque ligne est cliquable et déplie le
 * détail de CET électeur via getVoter, qui lui porte onlyVoters (voir
 * useVoterDetails) : un visiteur connecté non électeur peut donc voir la
 * liste mais pas déplier le détail, l'avis sobre le lui indique.
 *
 * Règle de design du site : peu d'information par défaut, l'animation prend
 * le devant. La liste elle-même est donc repliée par défaut, la carte
 * n'affiche que le titre + le compte et un bouton pour la déplier/replier —
 * le détail par ligne (VoterRow) et la discipline isError restent inchangés
 * une fois dépliée.
 */
const VoterList = ({
  votingAddress,
  currentRound,
  entries,
  isLoading,
  isError,
  refetch,
  panel = false,
  multiColumn = false,
  depositIdsByProposer,
}: VoterListProps) => {
  // Le détail PAR LIGNE (quelle adresse est dépliée) reste local à cette
  // carte, un niveau de hiérarchie en dessous de la carte elle-même : seul le
  // repli/dépli de la carte entière rejoint l'accordéon de la page.
  const [selected, setSelected] = useState<Address | undefined>(undefined)
  // Appelé inconditionnellement (règle des hooks) même en mode panneau, où sa
  // valeur ne sert simplement pas.
  const { expanded, toggle } = useCollapse("voters")
  const isOpen = panel || expanded

  // Renommé `toggleRow` pour ne pas entrer en collision avec le `toggle` de
  // la carte elle-même (useCollapse ci-dessus) : deux bascules distinctes,
  // deux noms distincts.
  const toggleRow = (voter: Address) => {
    setSelected((current) => (current === voter ? undefined : voter))
  }

  return (
    // Plafonnée au tiers de la largeur d'écran, libre en hauteur — sauf en
    // mode panneau, où la carte occupe déjà la seule colonne du menu de
    // section : lui garder ce plafond la rétrécirait sans raison.
    <Card className={panel ? undefined : "max-w-[33vw]"}>
      {!panel && (
        <CardHeader>
          {/* La LIGNE ENTIÈRE ouvre et referme la liste, pas seulement le
              chevron : une cible d'un pixel de haut n'est pas une commande.
              Même grammaire que le bandeau : le libellé en petites capitales
              espacées, la valeur à sa droite, et le chevron tout à droite (vers
              le bas au repos, vers le haut une fois ouvert). */}
          <button
            type="button"
            aria-expanded={expanded}
            onClick={toggle}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
          >
            <CardTitle className="flex items-baseline">
              <SectionLabel className="mr-2">Électeurs</SectionLabel>
              <span className="value-kanit">{entries.length}</span>
            </CardTitle>
            <Chevron open={expanded} />
          </button>
        </CardHeader>
      )}
      {isOpen && (
        <CardContent className="flex flex-col gap-2">
          {/* Easter egg : le chat remplace le message de chargement (cf.
              ProposalList). */}
          {isLoading && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/cash-cat.jpeg" alt="Chargement…" width={60} height={60} className="mx-auto block" />
          )}
          {/*
            isError et "liste vide" sont deux affirmations distinctes : un échec
            de lecture n'est pas une preuve d'absence d'électeurs, donc le
            message "aucun électeur" ne doit apparaître QUE si la lecture a
            réellement réussi et n'a rien trouvé.
          */}
          {!isLoading && isError && (
            <RetryAlert message="Impossible de lire les électeurs du contrat." onRetry={refetch} />
          )}
          {!isLoading && !isError && entries.length === 0 && (
            <p className="text-sm text-muted-foreground">Aucun électeur enregistré pour l&apos;instant.</p>
          )}
          {/*
            La liste reste affichée MÊME en erreur : le hook conserve la dernière
            lecture réussie, la masquer reproduirait exactement l'écran vide que
            l'alerte est censée dénoncer. Donnée possiblement périmée, signalée
            comme telle, vaut mieux qu'un vide mensonger.
          */}
          {!isLoading && (
            <div
              className={
                multiColumn
                  ? "grid grid-cols-1 items-start gap-2 sm:grid-cols-2 xl:grid-cols-3"
                  : "flex flex-col gap-2"
              }
            >
              {entries.map((entry) => (
                <VoterRow
                  key={entry.address}
                  votingAddress={votingAddress}
                  currentRound={currentRound}
                  entry={entry}
                  isSelected={selected === entry.address}
                  onToggle={() => toggleRow(entry.address)}
                  depositIdsByProposer={depositIdsByProposer}
                />
              ))}
            </div>
          )}
        </CardContent>
      )}
    </Card>
  )
}

export default VoterList
