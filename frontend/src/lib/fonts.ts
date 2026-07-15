import localFont from "next/font/local"
import { Libre_Baskerville, Kanit } from "next/font/google"

// Police secondaire : les états et les mentions de statut (phase, rôle...).
// Ethereal reste réservée aux titres.
export const libreBaskerville = Libre_Baskerville({
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  variable: "--font-libre",
  display: "swap",
})

// La police des VALEURS : ce que le libellé bleu annonce (la phase, le rôle, le
// nombre d'électeurs, le bloc d'ajout...). Le libellé nomme, Kanit informe — le
// contraste des deux dessins fait la lecture, et Libre Baskerville garde tout
// le reste. Le grec et le cyrillique de Kanit ne nous servent à rien, seul le
// latin est chargé.
export const kanit = Kanit({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  variable: "--font-kanit",
  display: "swap",
})

export const ethereal = localFont({
  src: "../fonts/EtherealDemo-Black.otf",
  variable: "--font-ethereal",
  display: "swap",
})
