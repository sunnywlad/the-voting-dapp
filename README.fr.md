# The Voting dApp

Une application de vote sur Ethereum : chacun crée son scrutin, choisit qui peut voter et publie un résultat que tout le monde peut vérifier. Pour les associations et les petits groupes, et pour les développeurs qui veulent lire une dApp complète.

**[Essayer la démo](https://the-voting-dapp.vercel.app)** sur le réseau de test Sepolia · [Voir la vidéo](https://www.loom.com/share/548da9e676704bbb905ffbf5431eb925) · [English version](README.md)

## Pourquoi

Dans un vote en ligne, l'organisateur contrôle en général le serveur qui compte. Ici, un contrat compte. Une fois un vote émis, personne ne peut le changer, organisateur compris.

- **Son propre scrutin.** On le crée en une transaction et on en devient le seul propriétaire.
- **Un vote complet.** Inscrire les électeurs, recueillir jusqu'à trois propositions par électeur, voter, dépouiller. Une égalité mène à un nouveau tour, trois au plus. Ensuite, le propriétaire choisit parmi les meneurs.
- **Un résultat public.** Chacun peut lire le gagnant, sans portefeuille.
- **Aucun serveur à croire.** L'application reconstruit chaque liste à partir des événements de la blockchain.

## Essayer

**En ligne.** Ouvrir la [démo](https://the-voting-dapp.vercel.app). On peut la parcourir sans portefeuille. Pour créer un scrutin, en connecter un avec un peu d'ETH de test Sepolia.

**Sur sa machine.** Il faut Node.js et npm. Tester les contrats :

```bash
git clone https://github.com/sunnywlad/the-voting-dapp.git
cd the-voting-dapp/backend
npm ci
npx hardhat test
```

Lancer le front, qui parle aux contrats déjà présents sur Sepolia :

```bash
cd ../frontend
npm ci
npm run dev
```

Il lit trois variables dans `frontend/.env.local` :

```
NEXT_PUBLIC_PROJECT_ID=<identifiant de projet Reown>
NEXT_PUBLIC_RPC_URL=<adresse RPC Sepolia avec clé, par exemple chez Infura>
ETHERSCAN_API_KEY=<clé Etherscan, côté serveur seulement, pour la recherche par date>
```

Le navigateur voit l'adresse RPC. Prendre une clé en lecture seule, limitée à son domaine.

## Comment c'est fait

| Partie | Rôle |
|---|---|
| [`VotingFactory.sol`](backend/contracts/VotingFactory.sol) | Crée un scrutin sous forme de clone (EIP-1167), environ 21 fois moins cher qu'un déploiement complet |
| [`voting.sol`](backend/contracts/voting.sol) | Un scrutin : ses phases, électeurs, propositions, votes et départages |
| [`frontend/`](frontend) | Next.js, React, wagmi, viem et Reown. Chacun ne voit que ce qu'il peut faire dans la phase en cours |

Contrats sur Sepolia, code source vérifié : [factory](https://sepolia.etherscan.io/address/0x38b06dFefFE69d064C602D028e00cDb5406b27f8#code), [scrutin](https://sepolia.etherscan.io/address/0x06A7d26B7eB92982Db2f795A9A063B4ECCb32d36#code).

Les [notes de conception](docs/notes-de-conception.fr.md) expliquent les choix de sécurité, les économies de gaz, l'interface et le travail avec des agents IA. La [page des contrats](backend/README.md) couvre les tests et le déploiement.

## État

- **48 tests de contrats passent** : 25 en Solidity, avec du fuzzing et un invariant, et 23 en TypeScript.
- **Réseau de test seulement.** Aucun audit externe : ne pas l'employer pour un vote à enjeu légal ou financier.
- **Les votes sont publics.** Le choix de chaque électeur se lit sur la blockchain.

## Crédits et licence

Construit par Wladimir Blaise pendant le parcours développeur blockchain d'Alyra. `voting.sol` est une version durcie du contrat de référence du cours.

MIT, comme l'indique l'en-tête de chaque contrat.
