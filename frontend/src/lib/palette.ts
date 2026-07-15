// Palette brute de la scène (chaîne d'inscription, globe à venir), copiée à
// l'identique de design/chain-registration-prototype.html : ce sont des
// couleurs de dessin (canal, points, lumière), pas des rôles UI — les rôles
// vivent dans les tokens oklch de globals.css et ne bougent pas d'ici.
//
// Pourquoi des constantes TS plutôt que des variables CSS : Lightning CSS
// (l'optimiseur de Turbopack) élague les propriétés personnalisées qu'aucune
// RÈGLE CSS n'utilise. Or nos usages sont des attributs SVG écrits en JSX,
// invisibles pour lui : les `--cyan`, `--turquoise`… déclarées dans :root
// étaient bel et bien supprimées du CSS servi, et `var(--cyan)` ne résolvait
// alors plus rien (dégradés noirs, rails au trait invalide donc invisibles).
export const PALETTE = {
  azur: "#2f7fe0",
  azurDeep: "#1a5cb0",
  turquoise: "#17b8ad",
  turquoiseDeep: "#0d8a82",
  cyan: "#61EFF2",
  electric: "#3aa2ff",
  ink: "#16283a",
  inkMuted: "#5c7186",
  line: "#d8e4ee",
  // Libellés en petites capitales (PHASE, RÔLE, ÉLECTEURS ENREGISTRÉS...) :
  // entre le cyan électrique et le gris sourd d'origine, tiré vers le bleu et
  // vers la lumière. oklch(0.68 0.070 240). Contraste 2,68:1 sur le fond de
  // page, en deçà du seuil d'accessibilité (4,5:1) : assumé pour un libellé
  // secondaire, mais c'est le prix de cette clarté.
  label: "#709FBF",
  // Cœur du reflet et centre des points : le blanc qui donne la brillance.
  white: "#ffffff",
  dotCore: "#eafcff",
  goldLight: "#FFF7E0",
  gold: "#E8C36A",
  goldDeep: "#F2C746",
  goldHalo: "#D4A94A",
} as const
