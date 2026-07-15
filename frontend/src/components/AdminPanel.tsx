'use client'

import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Chevron } from "@/components/VoterList"
import { useVotingWrite } from "@/hooks/useVotingWrite"
import type { Proposal } from "@/hooks/useProposals"

type AdminPanelProps = {
  votingAddress: Address
  status: number | undefined
  awaitingOwnerTieBreak: boolean
  tiedLeaderIds: Set<number>
  proposals: Proposal[]
  refetch: () => void
  // Mode panneau (colonne du SectionMenu, phases 1-5) : l'entrée « Gestion des
  // phases » (ou « Départage » en phase 4) nomme déjà la section, l'en-tête de
  // carte disparaît donc — même grammaire que VoterPanel/ProposalList. Hors
  // menu (aucun appelant restant depuis la conversion des statuts 4-5), il
  // reste faux et la carte garde son titre.
  panel?: boolean
  // Mode bandeau (ligne de statut du bandeau, phases 1-5, owner uniquement) :
  // « Gestion des phases » a quitté le menu, ce mode ne rend QUE le bouton de
  // transition de la phase courante, sans Card ni en-tête — même geste que
  // `panel` mais encore plus dépouillé (pas même la carte). Le cas départage
  // (status 4 && awaitingOwnerTieBreak) reste HORS bandeau : il vit dans la
  // colonne du SectionMenu, section « Départage » (`panel`, cf. plus bas),
  // donc ce mode renvoie `null` pour lui.
  bandeau?: boolean
}

// Une seule transition légale par phase (0 à 4) : le contrat revert toute
// autre transition ("Registering proposals cant be started now", etc.), donc
// autant n'afficher que celle qui peut réellement passer. La phase 5
// (VotesTallied) n'a plus de transition : aucune entrée, le panneau
// disparaît entièrement (cf. return null plus bas).
const PHASE_ACTIONS: Record<number, { label: string; fn: "startProposalsRegistering" | "endProposalsRegistering" | "startVotingSession" | "endVotingSession" | "tallyVotes" }> = {
  0: { label: "Démarrer l'enregistrement des propositions", fn: "startProposalsRegistering" },
  1: { label: "Clore l'enregistrement des propositions", fn: "endProposalsRegistering" },
  2: { label: "Démarrer la session de vote", fn: "startVotingSession" },
  3: { label: "Clore la session de vote", fn: "endVotingSession" },
  4: { label: "Comptabiliser les votes", fn: "tallyVotes" },
}

/**
 * Panneau owner : une seule transition de phase à la fois, celle que la
 * phase courante autorise (cf. PHASE_ACTIONS et voting.sol). Plus de bouton
 * du tout hors phase 0-4 (VotesTallied n'a pas de transition), pas de
 * fantôme désactivé.
 *
 * Phase 4 (VotingSessionEnded) se scinde en deux : tant que
 * awaitingOwnerTieBreak est false, tallyVotes suit le chemin normal
 * (PHASE_ACTIONS[4]) — il peut aussi bien conclure que rouvrir un tour de
 * départage, cf. tallyVotes côté contrat. Si le tour MAX_ROUNDS est resté à
 * égalité, tallyVotes lève TieBreakPendingOwnerResolution et le vrai bouton
 * à proposer devient resolveTie, un par proposition à égalité
 * (tiedLeaderIds, calculé par useProposals à partir du winningCount public).
 */
const AdminPanel = ({ votingAddress, status, awaitingOwnerTieBreak, tiedLeaderIds, proposals, refetch, panel = false, bandeau = false }: AdminPanelProps) => {
  const { write, isPending } = useVotingWrite(votingAddress, refetch)

  if (status === undefined) return null

  // Mode bandeau : rien à afficher pendant un départage en attente de l'owner
  // (ce cas reste porté par la Card de la disposition inverse) ni hors phase
  // 0-4 (VotesTallied n'a plus de transition).
  if (bandeau) {
    if (status === 4 && awaitingOwnerTieBreak) return null
    const bandeauAction = PHASE_ACTIONS[status]
    if (!bandeauAction) return null
    return (
      <button
        type="button"
        onClick={() => write(bandeauAction.fn)}
        disabled={isPending}
        className="flex cursor-pointer items-center gap-2 text-left disabled:cursor-default disabled:opacity-50"
      >
        {/* Triangle AVANT le texte pour une transition de phase : il lit comme
            un bouton « avancer » (▶ Comptabiliser les votes), pas comme le
            « aller » des actions de saisie (Voter/Déposer, triangle après). */}
        <Chevron open={false} direction="right" />
        <span className="font-serif">{bandeauAction.label}</span>
      </button>
    )
  }

  if (status === 4 && awaitingOwnerTieBreak) {
    const tiedProposals = proposals.filter((p) => tiedLeaderIds.has(p.id))
    // Mode panneau (colonne du SectionMenu, phases 1-5) : l'entrée «
    // Départage » nomme déjà la section, la Card et son en-tête disparaissent
    // — chaque choix reprend l'idiome d'action du site (texte Libre
    // Baskerville + triangle), plus le bouton plein `variant="outline"`.
    if (panel) {
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            Choisissez le vainqueur parmi les propositions à égalité.
          </p>
          {tiedProposals.map((proposal) => (
            <button
              key={proposal.id}
              type="button"
              onClick={() => write("resolveTie", [BigInt(proposal.id)])}
              disabled={isPending}
              className="flex cursor-pointer items-center gap-2 text-left disabled:cursor-default disabled:opacity-50"
            >
              <span className="font-serif break-words">
                #{proposal.id} — {proposal.description}
              </span>
              <Chevron open={false} direction="right" />
            </button>
          ))}
        </div>
      )
    }
    return (
      <Card>
        <CardHeader>
          <CardTitle>Départage</CardTitle>
          <CardDescription>
            Tous les tours de départage sont épuisés, à vous de choisir le vainqueur.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {tiedProposals.map((proposal) => (
            <Button
              key={proposal.id}
              variant="outline"
              onClick={() => write("resolveTie", [BigInt(proposal.id)])}
              disabled={isPending}
            >
              #{proposal.id} — {proposal.description}
            </Button>
          ))}
        </CardContent>
      </Card>
    )
  }

  const action = PHASE_ACTIONS[status]
  if (!action) return null

  return (
    <Card>
      {/* En mode panneau, le SectionMenu porte déjà le nom « Gestion des
          phases » : on retire l'en-tête pour ne pas le redire, comme les
          autres sections de la colonne. */}
      {!panel && (
        <CardHeader>
          <CardTitle>Gestion des phases</CardTitle>
        </CardHeader>
      )}
      <CardContent>
        {/* Triangle AVANT le texte, comme le bouton bandeau : une transition de
            phase lit comme un « avancer » (▶ …), à rebours des actions de saisie
            (Voter/Déposer) dont le triangle suit le texte. */}
        <button
          type="button"
          onClick={() => write(action.fn)}
          disabled={isPending}
          className="flex cursor-pointer items-center gap-2 text-left disabled:cursor-default disabled:opacity-50"
        >
          <Chevron open={false} direction="right" />
          <span className="font-serif">{action.label}</span>
        </button>
      </CardContent>
    </Card>
  )
}

export default AdminPanel
