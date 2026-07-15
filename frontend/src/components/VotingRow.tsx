'use client'

import { useState, type ReactNode } from "react"
import Link from "next/link"
import type { Address } from "viem"
import { Chevron } from "@/components/VoterList"
import type { MyVotingRole } from "@/hooks/useMyVotings"
import { WORKFLOW_STATUS_LABELS } from "@/hooks/useVotingRole"
import { shortAddress, subjectLabel } from "@/lib/utils"
import { PALETTE } from "@/lib/palette"

// Libellés français des rôles, ordre d'affichage (propriétaire d'abord).
const ROLE_LABELS: Record<MyVotingRole, string> = {
  owner: "Propriétaire",
  voter: "Électeur",
  requester: "Demandeur",
}
const ROLE_ORDER: MyVotingRole[] = ["owner", "voter", "requester"]

type VotingRowProps = {
  address: Address
  subject: string
  // Phase du workflow (liste générale). Absent sur « Mes votes ».
  status?: number
  // Propriétaire du vote (VotingSummary.owner / MyVoting.owner).
  owner?: Address
  // Compte connecté : pour marquer « vous » à côté du propriétaire quand c'est lui.
  account?: Address
  // Rôles cumulés de l'utilisateur (« Mes votes »).
  roles?: MyVotingRole[]
  // Bloc de CRÉATION du vote (VotingCreated) — liste générale seulement.
  createdAtBlock?: bigint
}

// Une ligne de détail : libellé en Libre Baskerville (police du corps) suivi de
// « : », puis la valeur en Kanit. Le contraste des deux dessins fait la lecture,
// jamais un libellé bleu (réservé aux SectionLabel).
const DetailRow = ({ label, value }: { label: string; value: ReactNode }) => (
  <span>
    {label} : <span className="value-kanit">{value}</span>
  </span>
)

/**
 * Une ligne de vote, sur le MÊME patron que VoterRow / ProposalRow des pages de
 * vote : carte à bordure bleue (`PALETTE.cyan`), SANS survol, dépliée par un
 * petit triangle. L'intitulé est un NOM (Libre Baskerville) et un lien vers le
 * vote ; le triangle ouvre le détail (libellé Baskerville + valeur Kanit).
 */
const VotingRow = ({ address, subject, status, owner, account, roles, createdAtBlock }: VotingRowProps) => {
  const [expanded, setExpanded] = useState(false)
  // « vous » à côté du propriétaire quand le compte connecté EST le propriétaire
  // (minuscules des deux côtés : viem checksumme les adresses décodées de l'ABI).
  const isOwnerYou = Boolean(owner && account && owner.toLowerCase() === account.toLowerCase())
  const roleLabel =
    roles && roles.length > 0
      ? ROLE_ORDER.filter((r) => roles.includes(r))
          .map((r) => ROLE_LABELS[r])
          .join(" · ")
      : undefined

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3" style={{ borderColor: PALETTE.cyan }}>
      <div className="flex items-center justify-between gap-2">
        {/* Intitulé = nom (Libre Baskerville) et lien vers le vote. */}
        <Link href={`/vote/${address}`} className="min-w-0 truncate">
          {subjectLabel(subject)}
        </Link>
        {/* Petit triangle : ouvre/ferme le détail de la carte. */}
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-label={expanded ? "Masquer le détail du vote" : "Voir le détail du vote"}
          className="shrink-0 cursor-pointer"
        >
          <Chevron open={expanded} size={11} />
        </button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-1 text-sm">
          {status !== undefined && (
            <DetailRow label="Statut" value={WORKFLOW_STATUS_LABELS[status] ?? "?"} />
          )}
          {owner && (
            <DetailRow
              label="Propriétaire"
              value={
                <>
                  {shortAddress(owner)}
                  {isOwnerYou && (
                    <span className="ml-1.5" style={{ color: PALETTE.cyan }}>
                      vous
                    </span>
                  )}
                </>
              }
            />
          )}
          {createdAtBlock !== undefined && (
            <DetailRow label="Créé au bloc" value={`#${createdAtBlock.toString()}`} />
          )}
          {roleLabel && <DetailRow label="Rôle" value={roleLabel} />}
        </div>
      )}
    </div>
  )
}

export default VotingRow
