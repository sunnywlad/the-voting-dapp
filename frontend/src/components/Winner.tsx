'use client'

import { useReadContract } from "wagmi"
import type { Address } from "viem"
import SectionLabel from "@/components/SectionLabel"
import { contractAbi } from "@/constants"
import type { Proposal } from "@/hooks/useProposals"

type WinnerProps = {
  votingAddress: Address
  proposals: Proposal[]
  // Mode panneau (colonne du SectionMenu, phase 5) : l'entrée « Résultat »
  // nomme déjà la section, aucun en-tête à répéter. Faux par défaut pour
  // l'usage public de la branche déconnecté (Voting.tsx), qui n'a pas de
  // SectionMenu pour le nommer à sa place.
  panel?: boolean
  // Total des votes exprimés au tour courant (GENESIS compris), dénominateur
  // du pourcentage du gagnant.
  totalVotes: number
}

/**
 * Écran final (status 5, VotesTallied), visible par TOUT connecté, électeur
 * ou non — c'est justement ce que permet la base de données d'events de
 * useProposals : plus de getOneProposal onlyVoters à contourner. winningId
 * et winningCount sont deux variables d'état publiques sans modifier.
 *
 * Cas GENESIS : winningProposalID vaut 0 par défaut quand un tour se
 * termine sans le moindre vote (cf. tallyVotes côté contrat, natspec de la
 * branche tiedLeadersCount <= 1). GENESIS n'émet jamais ProposalRegistered,
 * donc elle n'existe pas dans `proposals` : ce cas se traduit ici par un
 * message sobre plutôt que par une recherche de description qui échouerait.
 *
 * Grammaire du site, pas de Card : le libellé nomme (SectionLabel), la
 * valeur informe (Kanit) — la description d'une proposition est une DONNÉE,
 * donc Kanit elle aussi, jamais un intitulé. Sans `panel` (usage public de la
 * branche déconnecté, Voting.tsx), le composant reste nu : cet écran-là sera
 * repris dans une passe ultérieure, seule la lisibilité minimale compte ici.
 */
const Winner = ({ votingAddress, proposals, panel = false, totalVotes }: WinnerProps) => {
  const winningIdQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "winningProposalID",
  })

  const winningCountQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "winningCount",
  })

  const winningId = winningIdQuery.data
  const winningProposal = winningId !== undefined ? proposals.find((p) => p.id === Number(winningId)) : undefined

  const content = (
    <>
      {winningIdQuery.isLoading && (
        <p className="text-sm text-muted-foreground">Lecture du résultat…</p>
      )}

      {!winningIdQuery.isLoading && winningId !== undefined && winningProposal && (
        <div className="flex flex-col gap-2">
          <div>
            <SectionLabel className="mr-2">Proposition gagnante</SectionLabel>
            <span className="value-kanit">#{winningProposal.id}</span>
          </div>
          <p className="value-kanit break-words">{winningProposal.description}</p>
          {winningCountQuery.data !== undefined && (
            <div>
              <SectionLabel className="mr-2">Voix</SectionLabel>
              <span className="value-kanit">{winningCountQuery.data.toString()}</span>
            </div>
          )}
          <div>
            <SectionLabel className="mr-2">Auteur</SectionLabel>
            {/* Adresse COMPLÈTE ici (pas shortAddress) : l'écran de résultat est
                le seul endroit où l'auteur gagnant mérite d'être identifié sans
                ambiguïté. break-words pour qu'une adresse de 42 caractères ne
                déborde pas du panneau étroit. */}
            <span className="value-kanit break-words">{winningProposal.proposer}</span>
          </div>
          {winningCountQuery.data !== undefined && totalVotes > 0 && (
            <div>
              <SectionLabel className="mr-2">Part</SectionLabel>
              <span className="value-kanit">
                {Math.round((Number(winningCountQuery.data) / totalVotes) * 100)}&nbsp;%
              </span>
            </div>
          )}
          {winningProposal.votesByRound && winningProposal.votesByRound.length > 1 && (
            <div>
              <SectionLabel className="mr-2">Voix par tour</SectionLabel>
              <span className="value-kanit">
                {winningProposal.votesByRound.map((v, i) => `Tour ${i + 1} : ${v}`).join(" · ")}
              </span>
            </div>
          )}
        </div>
      )}

      {!winningIdQuery.isLoading && winningId !== undefined && !winningProposal && (
        <p className="text-sm text-muted-foreground">
          Aucun vote n&apos;a été exprimé, ce scrutin est resté sans gagnant.
        </p>
      )}
    </>
  )

  if (panel) {
    return <div className="flex flex-col gap-2 px-4">{content}</div>
  }

  // Usage public (branche déconnecté) : pas de SectionMenu pour nommer la
  // section, un centrage sobre suffit tant que l'écran visiteur n'a pas sa
  // propre passe de design.
  return <div className="mx-auto flex w-full max-w-md flex-col gap-2">{content}</div>
}

export default Winner
