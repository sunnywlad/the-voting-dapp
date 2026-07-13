import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

// Voting n'est plus déployable seul de façon utile : son constructeur verrouille désormais
// owner sur une adresse morte (voir le natspec du constructeur dans contracts/voting.sol), afin
// que seule VotingFactory puisse produire des votes réellement administrables, via des clones
// EIP-1167 initialisés atomiquement. Ce module déploie donc la factory, qui déploie elle-même
// l'implémentation Voting dans son propre constructeur (un seul artefact Ignition, pas de
// câblage manuel d'adresse entre deux déploiements).
export default buildModule("VotingFactoryModule", (m) => {
  const votingFactory = m.contract("VotingFactory");

  return { votingFactory };
});
