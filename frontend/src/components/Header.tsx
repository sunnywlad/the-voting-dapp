'use client'

import Link from "next/link"

// Barre de pied de page FIXE : visible quel que soit le scroll (le logotype et
// le portefeuille doivent rester atteignables partout). Son ombre est portée
// vers le HAUT (décalage y négatif), puisque la bordure éclairée est désormais
// celle du dessus.
const Header = () => {
  return (
    <header className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between border-t border-[#1a5cb0] bg-[oklch(0.984_0.009_213)] px-4 py-[1.1rem] shadow-[0_-10px_28px_-8px_rgba(26,92,176,0.35)]">
      <Link href="/" className="font-ethereal text-2xl italic">
        The Voting dApp
      </Link>
      {/* Le bouton Reown vit dans un Shadow DOM : aucun CSS externe ne l'atteint.
          Les custom properties, elles, héritent à travers la frontière. On les
          pose INLINE sur ce wrapper (un ancêtre plus proche que le :root de
          Reown l'emporte, et l'inline échappe à l'élagage de Lightning CSS) :
          fond effacé, et texte repeint en azur puisque le blanc « invert » du
          bouton plein disparaîtrait sur fond transparent. */}
      <div
        className="rounded-md border border-[#61EFF2] px-2 py-1"
        style={{
          '--apkt-tokens-core-backgroundAccentPrimary': 'transparent',
          '--apkt-tokens-theme-textInvert': '#2f7fe0',
        } as React.CSSProperties}
      >
        <appkit-button />
      </div>
    </header>
  )
}

export default Header
