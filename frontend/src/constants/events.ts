/**
 * Signatures d'events partagées entre les hooks (useVotings, useMyVotings,
 * useVoters, useRegistrationRequests, useProposals) et VoteRoute.tsx.
 *
 * Ces signatures doivent rester le MIROIR EXACT des events déclarés côté
 * voting.sol (Voting) et VotingFactory.sol (VotingCreated) : tout getLogs
 * filtré sur `event` compare le topic0 (hash de la signature) — une
 * signature qui diverge, même d'un simple renommage de paramètre non
 * indexé, ne matcherait plus aucun log réel.
 */
import { parseAbiItem } from "viem"

// VotingFactory.sol
export const votingCreatedEvent = parseAbiItem(
  "event VotingCreated(address indexed voting, address indexed owner, string subject)"
)

// voting.sol — `indexed` est obligatoire ici, et n'est pas décoratif : le
// contrat durci déclare `VoterRegistered(address indexed voterAddress)`,
// donc l'adresse voyage dans topics[1], pas dans data. Une signature sans
// `indexed` produit pourtant le MÊME topic0 (le hash ignore le mot-clé), si
// bien que getLogs ramène quand même les logs — mais viem cherche alors
// l'adresse dans un `data` vide, échoue à la décoder et, en mode non strict,
// renvoie `args.voterAddress === undefined`. Le filtre en aval jetait donc
// silencieusement tous les électeurs.
export const voterRegisteredEvent = parseAbiItem(
  "event VoterRegistered(address indexed voterAddress)"
)

// voting.sol
export const registrationRequestedEvent = parseAbiItem(
  "event RegistrationRequested(address indexed requester, string message)"
)

// voting.sol
export const proposalRegisteredEvent = parseAbiItem(
  "event ProposalRegistered(uint256 indexed proposalId, address indexed proposer, string description)"
)

// voting.sol
export const tieBreakStartedEvent = parseAbiItem("event TieBreakStarted(uint8 round)")

// voting.sol
export const votedEvent = parseAbiItem(
  "event Voted(address indexed voter, uint256 indexed proposalId)"
)
