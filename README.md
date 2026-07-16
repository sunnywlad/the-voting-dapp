# The Voting dApp

Une plateforme de vote décentralisée sur Ethereum : n'importe qui déploie son
propre scrutin, en gère la liste blanche, les propositions et les tours de
départage, et le résultat reste consultable par tous, portefeuille connecté ou
non.

Projet 3 de la formation Développeur Blockchain d'Alyra. Le projet impose un
`Voting.sol` de référence et une dApp Next.js qui l'orchestre ; il est ici
étendu en **factory de clones** et bâti selon un modèle d'orchestration d'agents
IA documenté plus bas.

- **Démo en production** : https://the-voting-dapp.vercel.app
- **Réseau** : Sepolia
- **Factory (vérifiée)** : [`0x38b06dFefFE69d064C602D028e00cDb5406b27f8`](https://sepolia.etherscan.io/address/0x38b06dFefFE69d064C602D028e00cDb5406b27f8#code)
- **Implémentation clonée (vérifiée)** : [`0x06A7d26B7eB92982Db2f795A9A063B4ECCb32d36`](https://sepolia.etherscan.io/address/0x06A7d26B7eB92982Db2f795A9A063B4ECCb32d36#code)

---

## Fonctionnalités

- **Création permissionless.** Toute adresse déploie son propre vote via la
  factory (clone EIP-1167, ~45k gaz contre ~2M pour un déploiement complet). Le
  créateur en devient l'unique propriétaire, immuable.
- **Cycle de vote complet.** Inscription des électeurs, dépôt des propositions
  (trois maximum par électeur), session de vote, dépouillement.
- **Départage.** En cas d'égalité, jusqu'à trois tours restreints aux seules
  propositions à égalité ; au-delà, le propriétaire tranche entre les meneurs.
- **Demande d'inscription on-chain.** Une adresse non inscrite peut solliciter le
  propriétaire, en joignant un message (≤ 140 octets), qu'il approuve depuis son
  panneau.
- **Affichage conditionnel.** L'interface se réorganise selon le couple
  rôle × phase (propriétaire, électeur, visiteur) et n'expose que les actions
  légitimes à l'instant courant.
- **Résultat public.** Le gagnant est lisible par quiconque, sans portefeuille.
- **Interface travaillée.** Un globe plasma en SVG figure le contrat en son cœur,
  chaque proposition en nœud orbital dont le rayon suit les voix ; l'ensemble se
  lit en temps quasi réel (sondage 10 s).

---

## Architecture

### Contrats (`backend/`)

- **`voting.sol`** — le scrutin, durci à partir du contrat de référence :
  - Suivi **incrémental** du gagnant à chaque vote, donc `tallyVotes` sans
    boucle : la faille de déni de service (un `tallyVotes` bornant sur un tableau
    de propositions non plafonné) est structurellement close.
  - **Départage sans boucle** : un compteur de tour et une double `mapping`
    (`voteCountsByRound`) remettent tous les électeurs à zéro en une seule
    incrémentation, sans jamais itérer.
  - **Clonable** : les initialiseurs de champ ne s'exécutant pas sur un clone, le
    seul état vif (`currentRound = 1`) est déplacé dans `initialize`, gardée
    contre la ré-initialisation ; l'implémentation est verrouillée par un
    propriétaire mort en constructeur.
  - `Voter` empaqueté sur un seul slot de 32 octets ; erreurs personnalisées ;
    événements enrichis (`ProposalRegistered(id, description)`) pour que le front
    reconstruise ses listes depuis les seuls logs ; natspec française complète.

- **`VotingFactory.sol`** — sans propriétaire, implémentation auto-déployée en
  constructeur, `createVoting()` atomique (clone + `initialize`, ce qui interdit
  tout front-run de l'initialisation), et une garde `isFromFactory` contre le
  hameçonnage (une URL `/vote/<adresse>` pointant un contrat étranger est
  rejetée).

Hardhat 3, déploiement par Ignition, contrats vérifiés sur Etherscan, Blockscout
et Sourcify.

### Frontend (`frontend/`)

Next.js (App Router), wagmi + viem, Reown AppKit pour la connexion, shadcn/ui.

- **La chaîne EST la base de données.** Aucun backend, aucun `localStorage` :
  chaque liste (votes, propositions, électeurs, demandes) est reconstruite à
  partir des événements. Un `getLogs` par type d'événement suffit, les données
  utiles voyageant dans les logs eux-mêmes.
- **Pagination des logs.** Les fournisseurs RPC plafonnent `eth_getLogs` (Infura :
  10 000 blocs et 10 000 résultats, moins de deux requêtes par seconde). Un
  helper `getLogsChunked` découpe l'intervalle en tranches **séquentielles** ;
  l'accueil ne charge que les blocs récents, avec un bouton « charger les plus
  anciens » pour que le coût suive la curiosité de l'utilisateur, pas l'âge du
  contrat.
- **Recherche sans lecture de chaîne.** Recherche d'un électeur par date ou par
  adresse, d'une proposition par auteur : tout est déjà en mémoire, les dates
  passant par un pont `bloc ↔ date` (route serveur vers l'API Etherscan V2).

---

## Sécurité et modifications du contrat

Le contrat de référence a été retravaillé, chaque changement motivé :

| Modification | Raison |
| --- | --- |
| `tallyVotes` sans boucle (gagnant incrémental) | Supprime le déni de service par tableau non borné |
| Départage sans boucle (compteur de tour + mapping) | Réinitialise tous les électeurs en O(1) |
| Empaquetage de `Voter` et du trio de tête sur un slot | Économie de gaz (un `SSTORE` au lieu de trois) |
| Erreurs personnalisées à la place des `require` chaînes | Gaz et lisibilité |
| Événements indexés et enrichis | Le front lit tout depuis les logs, sans getter par id |
| `renounceOwnership` révoquée ; propriétaire immuable | Un abandon en pleine session gèlerait le workflow |
| Clone verrouillé (`initialize` gardée, implémentation morte) | Interdit la ré-initialisation et le vol de l'implémentation |
| `isFromFactory` sur la factory | Garde anti-hameçonnage sur les routes `/vote/<adresse>` |

Natspec intégrale en français, pour la cohérence avec les commentaires du contrat
d'origine.

---

## Usage de l'IA

Le projet a été annoncé par le formateur comme devant être **construit avec l'IA**
: ce qui est évalué n'est pas le codage solo, mais la maîtrise d'agents de code.
Cette section documente comment.

### Le modèle d'orchestration

Un **orchestrateur** (Fable 5, puis Opus) n'écrit jamais le code lui-même, hormis
des correctifs triviaux dont il assume la responsabilité. Il dispatche **un
sous-agent Sonnet par phase de construction**, chacun avec un brief autonome
(état vérifié, livrable exact, « les pièges » passés mot pour mot), puis :

1. relit le diff lui-même ;
2. rejoue la vérification (`tsc --noEmit` côté front, `hardhat compile` côté
   contrats) de sa propre main ;
3. s'arrête pour l'arbitrage humain avant la phase suivante.

Les discussions de conception ont lieu **avant** tout dispatch. Ce motif, plus de
vingt dispatches au total, est lui-même la trace de l'usage de l'IA que la grille
évalue : le développeur pilote la conception, les agents exécutent.

### L'humain a conduit la conception

Les décisions structurelles reviennent au développeur, jamais aux agents :

- Il a **repéré lui-même** la faille de déni de service dans `tallyVotes` et en a
  commandé la correction.
- L'architecture « base de données nourrie par les événements » est son
  intuition ; sa question « peut-on retrouver la description sans modifier le
  contrat ? » a fait émerger l'alternative du décodage de calldata avant qu'il ne
  choisisse l'événement enrichi.
- Il a refusé que les électeurs saisissent un identifiant de proposition à
  l'aveugle, ce qui a façonné l'interface de vote.
- Il a proposé de porter le concept de départage depuis son propre Projet 1, fixé
  le plafond à trois tours, et déféré la sémantique du départage à une phase
  dédiée plutôt que de tout empaqueter.
- Sur la liste blanche, il a d'abord proposé un flux hors-chaîne, puis s'est ravisé
  vers l'on-chain en un échange une fois les coûts cachés exposés (couche de
  persistance, authentification SIWE, intermédiaire de confiance). « On-chain ce
  qui engage. »
- Il a tenu le périmètre serré tout du long : modes de majorité écartés, plafond
  global de propositions rejeté après avoir entendu l'argument anti-censure.

### La rigueur : ne rien croire de mémoire

Un épisode résume la méthode. Un camarade rapporte au formateur que « viem limite
`getLogs` à 10 000 blocs, donc la dApp casse ~33h après le déploiement ». Le
développeur n'a pas pris la mise sur parole et a demandé comment sa propre
application y résistait. Réponse, après lecture du code : elle n'y résistait pas.

Tout a alors été **vérifié par curl contre les RPC réels**, rien tiré de la
mémoire du modèle :

- Le plafond n'est pas celui de viem mais une **politique de fournisseur**, et
  elle varie (thirdweb 10 000, publicnode 50 000).
- Les RPC publics **mentent en silence** : `publicnode` a renvoyé `[]`, sans
  erreur, sur un intervalle où 46 logs existent démonstrablement. Une dApp sur RPC
  public peut afficher « aucun vote » avec un aplomb total. D'où le passage à un
  fournisseur à clé.
- Le vrai plafond d'Infura, mesuré : 10 000 blocs ET 10 000 résultats, et moins de
  deux `getLogs` par seconde, un `Promise.all` de trois requêtes déclenchant un
  429 réel.

Le bug était réel, trouvé une quinzaine d'heures avant qu'il ne se déclenche, et
le correctif est architectural (pagination séquentielle) plutôt qu'un rustinage.
Le processus est l'artefact : l'humain refuse la parole d'un pair, l'agent refuse
sa propre mémoire, trois fournisseurs sont interrogés directement.

### Le débogage instrumenté plutôt que la devinette

La règle « mesurer avant de théoriser » a payé plusieurs fois :

- **Lightning CSS élague les variables CSS qu'aucune règle n'utilise.** Les nœuds
  du globe sortaient noirs : trois mesures dans la console (variable calculée à
  `""`, comptage des `<line>`, attribut réellement écrit) ont écarté les fausses
  pistes d'un coup. Les couleurs de scène, écrites en attributs SVG donc
  invisibles à l'optimiseur, avaient été supprimées à la compilation. Correctif :
  un module TypeScript pour la palette, hors de portée de l'élagueur.
- **`scrollHeight` ment.** Un conteneur flex en `overflow:auto` ne compte pas le
  débordement de ses enfants dans son `scrollHeight` ; la mesure l'a montré (la
  dernière carte pendait 62 px sous le bord, `scrollHeight === clientHeight`), là
  où la théorie aurait tourné en rond. Le passage en flux bloc a réglé le scroll.
- **`log.address` arrive brut du RPC (minuscule) quand `log.args.*` est
  checksummé par viem.** Une `Map` indexée sur l'un et interrogée avec l'autre rate
  en silence. Diagnostiqué à partir de deux captures d'écran, confirmé dans les
  sources de viem, corrigé par une normalisation à l'entrée.

### Les pièges d'environnement, montrés et non lissés

Sur une machine à 8 Go de RAM, deux `npm install` lancés par un agent ont gelé
WSL2 : les installations lourdes tournent désormais dans le terminal du
développeur, jamais dans un agent (WSL2 plafonné à 4 Go, swap 8 Go). Des commandes
`!`-préfixées ont silencieusement échoué, faisant croire à un correctif inopérant
trois fois de suite : la leçon, quand un correctif « ne prend pas », est de vérifier
qu'il s'est bien exécuté (mtime du lockfile, log npm) avant de re-théoriser le bug.

Le journal complet des décisions et incidents, dispatch par dispatch, se trouve
dans les notes de projet du développeur et a servi de matière première à cette
section.

---

## Lancer le projet en local

### Contrats

```shell
cd backend
npm install
npx hardhat compile
npx hardhat test
```

Déploiement local :

```shell
npx hardhat node                                   # dans un terminal
npx hardhat ignition deploy ignition/modules/Voting.ts --network localhost
```

Déploiement Sepolia (clé via `hardhat-keystore`) :

```shell
npx hardhat ignition deploy ignition/modules/Voting.ts --network sepolia --verify
```

### Frontend

```shell
cd frontend
npm install
npm run dev
```

Variables d'environnement (`frontend/.env.local`) :

```
NEXT_PUBLIC_PROJECT_ID=<Reown project id>
NEXT_PUBLIC_RPC_URL=<URL RPC Sepolia à clé, ex. Infura>
ETHERSCAN_API_KEY=<clé Etherscan, côté serveur uniquement>
```

`NEXT_PUBLIC_RPC_URL` est nécessairement exposée (c'est le navigateur qui appelle
le RPC) : la clé Infura, en lecture seule, est protégée par la liste blanche
d'origines d'Infura. La clé Etherscan, sans liste blanche possible, reste
strictement côté serveur, derrière une route.
