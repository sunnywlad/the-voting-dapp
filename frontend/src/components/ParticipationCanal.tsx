'use client'

import { PALETTE } from "@/lib/palette"

type ParticipationCanalProps = {
  votedCount: number
  totalVoters: number
}

/**
 * Canal de participation, phases 3-5 (vote en cours, clos, dépouillé) : une
 * colonne fine posée tout à gauche du globe, dans la même cellule de scène —
 * elle occupe l'axe x qui restait libre, le globe occupant déjà l'y. Purement
 * présentationnel, aucune écriture, aucun appel : les deux comptes viennent
 * des hooks déjà lus par Voting.tsx (proposalsQuery.currentRoundTotalVotes,
 * votersQuery.voters.length).
 *
 * Couleurs en style INLINE, jamais en variable CSS : Lightning CSS (Turbopack)
 * élague toute custom property qu'aucune RÈGLE CSS n'utilise, et un
 * `var(--cyan)` posé dans un attribut ou un style dynamique se résout alors à
 * rien (dégradés noirs) — piège déjà rencontré sur PlasmaGlobe et
 * RegistrationChain, qui suivent donc ce même pattern de constantes PALETTE.
 *
 * Pas de glow ici : le glow (nœuds, cœur) est réservé au globe, cf. la règle
 * du site sur PlasmaGlobe.
 */
const ParticipationCanal = ({ votedCount, totalVoters }: ParticipationCanalProps) => {
  const fraction = totalVoters > 0 ? Math.min(1, votedCount / totalVoters) : 0
  const pct = Math.round(fraction * 100)

  return (
    // Le rail s'étire à la hauteur du globe (rangée `items-stretch` de
    // Voting.tsx), lui-même désormais rogné de son bas vide : le canal fait donc
    // ~le diamètre du globe, sans forcer à scroller.
    <div className="flex w-12 flex-shrink-0 flex-col items-center gap-2 sm:w-16">
      {/* Le mot court PARALLÈLEMENT à la barre : écrit verticalement (le lecteur
          incline la tête), posé À GAUCHE du rail (côté opposé au globe) et
          lisible de BAS EN HAUT — d'où `rotate-180` par-dessus `vertical-rl`.
          Même monospace que la légende d'état vide de la phase 0
          (« Aucune demande… »). */}
      {/* `relative` : le rail est centré dans la colonne (`justify-center`), et
          le label sort du flux (absolu, collé à gauche) pour ne PLUS décaler ce
          centre — sinon la barre penche à droite et les deux lignes du bas, elles
          centrées sur la colonne, ne tombent plus dessous. */}
      <div className="relative flex flex-1 items-stretch justify-center">
        <span
          className="absolute top-1/2 right-full mr-1.5 -translate-y-1/2 rotate-180 font-mono text-xs [writing-mode:vertical-rl]"
          style={{ color: PALETTE.inkMuted }}
        >
          Participation
        </span>
        {/* Rail : fond azur pâle, rempli DEPUIS LE BAS par un dégradé vertical
            cyan (bas) → turquoise (haut), jusqu'à la fraction votée. Il s'étire à
            la hauteur de la rangée (`items-stretch`), donc à celle du globe. */}
        <div
          className="relative w-2.5 overflow-hidden rounded-full"
          style={{ background: `${PALETTE.azur}26` }}
        >
        <div
          className="absolute inset-x-0 bottom-0 overflow-hidden rounded-full transition-[height] duration-700 ease-out"
          style={{
            height: `${fraction * 100}%`,
            background: `linear-gradient(to top, ${PALETTE.cyan}, ${PALETTE.turquoise})`,
          }}
        >
          {/* Lame de lumière qui remonte la portion remplie, style reflet de la
              phase 0 (cf. .participation-sheen dans globals.css). */}
          <div
            aria-hidden
            className="participation-sheen absolute inset-x-0 bottom-0 h-1/3"
            style={{
              background: "linear-gradient(to top, transparent, rgba(255,255,255,0.75), transparent)",
            }}
          />
        </div>
        </div>
      </div>
      {/* Comptage dans la MÊME monospace que le label et la légende de la
          phase 0, pour que la visualisation parle d'une seule voix. */}
      <span className="font-mono text-xs whitespace-nowrap" style={{ color: PALETTE.inkMuted }}>
        {votedCount}/{totalVoters}
      </span>
      <span className="font-mono text-[0.7rem] whitespace-nowrap opacity-70" style={{ color: PALETTE.inkMuted }}>
        {pct}&nbsp;%
      </span>
    </div>
  )
}

export default ParticipationCanal
