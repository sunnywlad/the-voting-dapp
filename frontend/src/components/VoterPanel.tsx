'use client'

import { useEffect, useRef, useState } from "react"
import type { Address } from "viem"
import { Card, CardHeader, CardContent } from "@/components/ui/card"
import { Chevron } from "@/components/VoterList"
import SectionLabel from "@/components/SectionLabel"
import { useVotingWrite } from "@/hooks/useVotingWrite"
import { PALETTE } from "@/lib/palette"

type VoterPanelProps = {
  votingAddress: Address
  status: number | undefined
  hasVoted: boolean
  votedProposalId: number | undefined
  proposalsCount: number | undefined
  refetch: () => void
  // Mode panneau (phase 1, cf. SectionMenu) : le menu porte déjà le nom de la
  // section, l'en-tête disparaît donc entièrement. Le quota qu'il portait
  // (seule autre information de l'en-tête) migre à côté du champ, cf. plus
  // bas.
  panel?: boolean
}

// Miroir de MAX_PROPOSALS_PER_VOTER côté contrat (cf. voting.sol) : plafond
// PAR électeur, pas global.
const MAX_PROPOSALS_PER_VOTER = 3

/**
 * Panneau électeur : proposer une description. Voter se fait désormais
 * depuis ProposalList (Étape 7), en choisissant dans la liste des
 * propositions reconstruite depuis les events ProposalRegistered — Wladimir
 * ne voulait pas d'un id tapé à l'aveugle, donc plus de formulaire setVote
 * ici. addProposal revert hors phase ProposalsRegistrationStarted (status 1) :
 * le panneau ne s'affiche donc que là (cf. rapport Étape 8).
 */
const VoterPanel = ({
  votingAddress,
  status,
  hasVoted,
  votedProposalId,
  proposalsCount,
  refetch,
  panel = false,
}: VoterPanelProps) => {
  const [description, setDescription] = useState("")
  const { write, isPending } = useVotingWrite(votingAddress, () => {
    setDescription("")
    refetch()
  })

  // Le champ grandit avec le texte : une proposition n'a AUCUNE longueur
  // maximale côté contrat (seul le vide est refusé, cf. addProposal), donc un
  // champ d'une ligne cacherait à son auteur ce qu'il est en train de graver
  // dans la chaîne. On remet la hauteur à zéro avant de la lire, sans quoi
  // `scrollHeight` resterait bloqué sur la plus grande hauteur jamais atteinte
  // et le champ ne saurait plus rétrécir quand on efface.
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight}px`
  }, [description])

  if (status !== 1) return null

  // Le contrat exige une description non vide (revert sinon) : on le
  // reflète côté client, le toast de revert reste le filet de sécurité.
  const isDescriptionValid = description.trim().length > 0
  const isAtQuota = (proposalsCount ?? 0) >= MAX_PROPOSALS_PER_VOTER

  // On envoie la description ROGNÉE, pas celle du champ : les espaces de bord
  // partent en chaîne, y sont payés au gaz, et ressortent tels quels dans tous
  // les logs à jamais. Le contrat, lui, ne refuse qu'une chaîne vide : "   "
  // passerait sa garde et graverait une proposition blanche.
  const handleAddProposal = () => {
    if (!isDescriptionValid || isAtQuota) return
    write("addProposal", [description.trim()])
  }

  return (
    <Card>
      {!panel && (
        <CardHeader>
          {/* Panneau d'action, pas d'information à replier : il reste ouvert,
              contrairement aux cartes de lecture (VoterList/ProposalList/
              VoteDashboard) — pas de triangle ici. Le quota, jadis poussé tout
              à droite par un `justify-between`, suit désormais IMMÉDIATEMENT
              le titre, même idiome que la ligne "Électeurs" de VoterList
              (libellé + valeur collés, alignés sur la ligne de base, rien ne
              les écarte). */}
          <div className="flex items-baseline">
            <SectionLabel className="mr-2">Déposer une proposition</SectionLabel>
            <span className="value-kanit">
              {proposalsCount ?? 0} / {MAX_PROPOSALS_PER_VOTER}
            </span>
          </div>
        </CardHeader>
      )}
      <CardContent className="flex flex-col gap-4">
        {/* Le quota au ras du champ, là où la main écrit : le doublon avec le
            compte de la barre est assumé, le menu dit combien on a déposé, le
            panneau dit combien il en reste. */}
        {panel && (
          <span className="value-kanit">
            {proposalsCount ?? 0} / {MAX_PROPOSALS_PER_VOTER}
          </span>
        )}
        <div className="flex items-start gap-2">
          {/* Un `textarea`, plus un `Input` : la primitive shadcn est un
              `<input>`, incapable de passer à la ligne. Il porte donc ici les
              mêmes classes qu'elle, moins la hauteur fixe (`h-8`), que
              l'auto-agrandissement remplace. `resize-none` : la poignée de
              redimensionnement du navigateur se battrait avec la hauteur que
              nous écrivons nous-mêmes. */}
          <textarea
            ref={field}
            rows={1}
            placeholder="Description de la proposition"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={isPending}
            style={{ borderColor: PALETTE.cyan }}
            className="min-w-0 flex-1 resize-none overflow-hidden rounded-lg border border-input bg-transparent px-4 py-3 text-base leading-relaxed transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
          />
          {/* Triangle couché, même dessin que sur VoterSearch : une action qui
              pousse en avant plutôt qu'un bouton texte. Il reste sur la
              PREMIÈRE ligne du champ quand celui-ci grandit (`items-start`),
              plutôt que de descendre au fil de la frappe. */}
          <button
            type="button"
            onClick={handleAddProposal}
            disabled={isPending || !isDescriptionValid || isAtQuota}
            aria-label="Déposer la proposition"
            // `mt-3` : le retrait haut du champ (py-3). Le triangle se pose
            // ainsi sur la PREMIÈRE ligne du texte, pas sur l'arête de la
            // boîte — et il y reste quand le champ grandit.
            className="ml-auto mt-3 cursor-pointer p-1 disabled:cursor-default"
          >
            <Chevron open={false} direction="right" />
          </button>
        </div>

        {isAtQuota && (
          <p className="text-sm text-muted-foreground">Plafond atteint.</p>
        )}

        {hasVoted && (
          <p className="text-sm text-muted-foreground">
            Vous avez déjà voté pour la proposition <span className="value-kanit">#{votedProposalId}</span>.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export default VoterPanel
