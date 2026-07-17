'use client'

import { useEffect, useState } from "react"

// Préférence système "animations réduites", écoutée en direct : lue une
// première fois au montage, puis mise à jour si l'utilisateur la change dans
// son OS/navigateur sans recharger la page (mq.addEventListener("change")).
export function useReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    setReducedMotion(mq.matches)
    const onChange = () => setReducedMotion(mq.matches)
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [])

  return reducedMotion
}
