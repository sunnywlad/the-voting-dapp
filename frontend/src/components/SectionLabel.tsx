/**
 * Le libellé de section : petites capitales bleutées, halo azur tombant sous la
 * ligne. C'est la tête de la grammaire de repli du site (libellé + valeur +
 * triangle), et elle est la même partout : bandeau, cartes, panneaux owner.
 *
 * Toute son apparence vit dans la classe `.label-caps` (globals.css), une seule
 * déclaration pour tous les écrans ; ce composant n'existe que pour qu'aucun
 * écran n'ait à la nommer, ni à en recopier les cinq lignes. Elle ne varie
 * JAMAIS : l'entrée active du menu de section se signale par un filet posé sous
 * elle (cf. SectionMenu), jamais par une lettre qui changerait de teinte.
 */
const SectionLabel = ({ children, className = "" }: { children: string; className?: string }) => (
  <span className={`label-caps ${className}`}>{children}</span>
)

export default SectionLabel
