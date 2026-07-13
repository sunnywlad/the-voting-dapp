import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Fallback sobre pour un intitulé de vote facultatif et laissé vide côté
// contrat (cf. useCreateVoting/VotingFactory) : jamais une chaîne vide
// affichée telle quelle dans l'UI.
const SUBJECT_FALLBACK = "Vote sans intitulé"

// Affichage court d'une adresse (les six premiers caractères, une ellipse,
// les quatre derniers) : pattern répété dans plusieurs composants (Home,
// Voting, VoterList, VoteDashboard, RegistrationRequests...), factorisé ici
// pour n'avoir qu'un seul endroit à faire évoluer.
export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`
}

// Intitulé affichable d'un vote : le champ `subject` est facultatif côté
// contrat (peut être une chaîne vide), donc jamais affiché tel quel sans
// vérifier qu'il contient autre chose que des espaces.
export function subjectLabel(subject: string): string {
  return subject.trim().length > 0 ? subject : SUBJECT_FALLBACK
}
