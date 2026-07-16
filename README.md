# The Voting dApp

Plateforme de vote décentralisée sur Ethereum : chacun déploie son propre
scrutin, en gère la liste blanche, les propositions et les départages ; le
résultat reste consultable par tous, avec ou sans portefeuille.

- **Démo en production** : https://the-voting-dapp.vercel.app
- **Réseau** : Sepolia
- **Factory (vérifiée)** : [`0x38b06dFefFE69d064C602D028e00cDb5406b27f8`](https://sepolia.etherscan.io/address/0x38b06dFefFE69d064C602D028e00cDb5406b27f8#code)
- **Implémentation clonée (vérifiée)** : [`0x06A7d26B7eB92982Db2f795A9A063B4ECCb32d36`](https://sepolia.etherscan.io/address/0x06A7d26B7eB92982Db2f795A9A063B4ECCb32d36#code)
- **Annexes dans docs** : memory.md du projet, journal.md écrit par l'IA au fur et à mesure, architecture.md écrit au préalable à partir des cours, avant de démarrer le projet
- **Prototypes** : les artefacts d'animation sont accessible dans design

- **Vidéos de présentation Loom** : plusieurs vidéos car limitation à 5min par vidéo, et les temps de chargement de Metamask/Sepolia allongent chaque vidéo
https://www.loom.com/share/7610ff0f0c7146438565f8b2a1da714d


## Sommaire

1. [Présentation du projet](#partie-1-présentation-du-projet)
2. [Sécurité et optimisation gas](#partie-2-sécurité-et-optimisation-gas)
3. [Méthode de travail développeur et IA](#partie-3-méthode-développeur-et-ia)
4. [Configuration](#configuration)

---

## Partie 1. Présentation du projet

### Fonctionnalités

- **Création permissionless** : toute adresse déploie son vote via la factory
  → propriétaire unique, immuable.
- **Cycle complet** : inscription des électeurs, propositions (3 max par
  électeur), vote, dépouillement.
- **Départage** : jusqu'à 3 tours entre propositions à égalité ; au-delà, le
  propriétaire tranche entre les meneurs.
- **Demande d'inscription on-chain** : une adresse non inscrite sollicite le
  propriétaire, message ≤ 140 octets → approbation depuis son panneau.
- **Affichage conditionnel** : interface selon le couple rôle × phase
  (propriétaire, électeur, visiteur), seules les actions légitimes exposées.
- **Résultat public** : gagnant lisible par quiconque, sans portefeuille.
- **Interface travaillée** : globe plasma en SVG, le contrat en cœur, chaque
  proposition en nœud dont le rayon suit les voix, temps quasi réel
  (sondage 10 s).

### Architecture

**Contrats (`backend/`)** : Hardhat 3, déploiement par Ignition, contrats
vérifiés sur Etherscan, Blockscout et Sourcify.

- `voting.sol` : le contrat de référence durci (workflow en phases, suivi
  incrémental du gagnant, départage multi-tours, demandes d'inscription),
  clonable.
- `VotingFactory.sol` : sans propriétaire ; implémentation auto-déployée en
  constructeur ; `createVoting()` atomique (clone + `initialize`) ; garde
  `isFromFactory` anti-hameçonnage.

**Frontend (`frontend/`)** : Next.js (App Router), wagmi + viem, Reown AppKit,
shadcn/ui.

- **La chaîne est la base de données** : ni backend, ni `localStorage` ;
  chaque liste (votes, propositions, électeurs, demandes) reconstruite depuis
  les événements → un `getLogs` par type, les données utiles dans les logs.
- **Pagination des logs** : les fournisseurs RPC plafonnent `eth_getLogs` →
  helper `getLogsChunked`, tranches séquentielles. Accueil limité aux blocs
  récents + « charger les plus anciens ».
- **Recherche sans lecture de chaîne** : électeur par date ou adresse,
  proposition par auteur, tout déjà en mémoire ; dates via un pont
  bloc ↔ date (route serveur → API Etherscan V2).

### L'interface

Direction personnelle : azur + turquoise sur fond blanc-bleuté, cartes sans fond ni
contour, la lueur réservée aux scènes, le contre-pied des sites vibecodés au
thème dark et au liquid glass. Peu d'information par défaut : l'information
passe d'abord par le visuel. Minimalisme, couleurs calmes, animations
lénifiantes. Inspiration : l'été (l'azur du ciel, la mer), l'information pure
circulant par la blockchain sous forme de lumière. Les animations rappellent que la blockchain unit des utilisateurs isolés géographiquement : chaine d'électeurs, coeur du globe.

- **Typographie** : petites capitales bleutées
  pour les intitulés, Kanit pour l'information. Libre Baskerville pour le
  corps ; Ethereal réservée au wordmark (fonte demo, 56 glyphes, ni accents ni
  chiffres → le hero en anglais).
- **Une scène par phase.** Phase 0 : la chaîne d'inscription, un électeur =
  un maillon, un nœud de genèse pour le déploiement. Ensuite le globe plasma :
  cœur = le contrat, nœud = une proposition, rayon = ses voix (exposant
  glissant avec l'échelle) ; état vide = un globe vivant aux filaments
  orphelins ; pendant le vote, canal de participation vertical ; au
  dépouillement, gagnant doré, globe à mi-vitesse.
- **Grammaire de menu** : barre horizontale sous le bandeau, colonne
  d'affichage à section unique, l'action de la phase en tête
  (Déposer / Voter), listes extensibles en pleine largeur.
- **Accueil** : globe décoratif plein cadre derrière le hero ; onglet
  « Mes votes » par défaut (scan de topics + filtre `isFromFactory`).
- **Vues restreintes** : déconnecté, ou connecté ni inscrit ni propriétaire →
  l'existence des votes et, une fois dépouillé, le gagnant seul ; le déroulé
  reste réservé aux inscrits.

---

## Partie 2. Sécurité et optimisation gas

Chaque choix écrit et motivé dans la natspec (cohérente avec les commentaires du contrat d'origine).

### Sécurité

- **Déni de service supprimé** : le `tallyVotes` d'origine bouclait sur un
  tableau non plafonné → dépouillement hors limite de gaz possible, scrutin
  gelé. Désormais : gagnant suivi à chaque vote, `tallyVotes` réduit à un
  changement de statut, zéro boucle.
- **Départage sans boucle** : compteur de tour + double mapping
  `voteCountsByRound` → remise à zéro de tous les électeurs en une
  incrémentation ; éligibilité au tour suivant = une comparaison, jamais une
  liste reconstruite.
- **Départage borné** : tours plafonnés (`MAX_ROUNDS = 3`), au-delà
  `resolveTie` fait trancher le propriétaire → une égalité persistante ne peut
  pas geler le scrutin en tours illimités.
- **Sûreté du clone** : les initialiseurs de champ ne s'exécutent pas sur un
  clone EIP-1167 → le seul état vif (`currentRound = 1`) passe dans
  `initialize`, gardée contre la ré-initialisation. Implémentation
  neutralisée : propriétaire fixé à une adresse morte en constructeur →
  impossible de la faire passer pour un vrai vote.
- **`createVoting()` atomique** : clone + `initialize` en une transaction →
  fenêtre de front-run fermée.
- **Garde anti-hameçonnage** : mapping `isFromFactory`. Une URL
  `/vote/<adresse>` vers un contrat étranger → rejetée, car n'importe qui
  peut émettre les mêmes événements et se faire passer pour un vote.
- **Propriétaire immuable** : `renounceOwnership` révoquée, aucun
  `transferOwnership` → un abandon en pleine session gèlerait le workflow.
- **Demande d'inscription inoffensive** : gatée par la phase, n'accorde aucun
  droit → nourrit seulement le panneau du propriétaire via un événement.

### Optimisation gas

- **Clones plutôt que déploiements complets** : ~45k gaz par vote au lieu
  de ~2M.
- **Empaquetage du stockage** : trio de tête (`winningProposalID` `uint128`,
  `winningCount` et `tiedLeadersCount` `uint64`) sur un slot → prendre la tête
  = un `SSTORE` au lieu de trois. Propriétaire, tour, drapeau de départage et
  statut sur un autre slot → `initialize` n'écrit qu'une fois. `struct Voter`
  sur 32 octets. Bornes argumentées en natspec (un `uint64` couvre ~1,8·10¹⁹
  voix).
- **Erreurs personnalisées** à la place des `require` à chaîne ; erreur unique
  `WrongWorkflowStatus(expected, current)` derrière un modifier `atStatus`.
- **Vestige retiré** : `Proposal.voteCount` sorti du stockage (tableau devenu
  `string[]`) → décomptes reconstruits depuis les logs `Voted`.
- **Événements enrichis** : `ProposalRegistered(id, description)` + `proposer`
  indexé → le front rebâtit tout depuis les logs, sans getter par identifiant.
- **Coût RPC (hors gas)** : l'accueil ne charge que les blocs récents,
  « charger les plus anciens » à la demande → le coût suit la curiosité de
  l'utilisateur, pas l'âge du contrat.

### Deux arbitrages assumés

- **Pas de plafond de longueur sur une proposition** : le gaz est le plafond.
  `addProposal` ne refuse que la chaîne vide (côté front, `trim()` avant envoi :
  une suite d'espaces franchirait la garde).
- **Pas de plafond global de propositions**, trois par électeur seulement : un
  plafond global serait un levier de censure, la liste blanche bloque déjà les
  Sybil.

---

## Partie 3. Méthode de travail développeur et IA

Projet explicitement à construire avec l'IA

Trois artefacts bruts du workflow accompagnent ce README, versés tels quels
au repo : [`docs/memory.md`](docs/memory.md), la mémoire persistante de
l'orchestrateur sur le projet (état courant, conventions verrouillées,
template de dispatch) ; [`docs/journal.md`](docs/journal.md), le journal daté
des décisions et des pièges ; et le
[plan d'architecture initial](docs/architecture.md),
les neuf étapes rédigées avant la construction.

### Un plan d'abord

Document d'architecture Markdown rédigé en amont : la dApp en neuf étapes
(connexion du portefeuille, garde de montage, rôle, écritures, listes
reconstruites depuis les événements, matrice rôle × phase, déploiement).
Construction dans cet ordre, backend puis frontend, un sous-agent par étape →
le code avance contre une trame déjà comprise.

### Le modèle d'orchestration

```
Discussion de conception (moi <-> IA)
  |
Modèle principal (Fable 5 / Opus 4.8) : n'écrit pas les gros morceaux de code,
sauf correctifs courts
  |
  -> dispatch un sous-agent Sonnet 5, brief autonome (état vérifié,
     livrable exact, pièges passés mot pour mot)
  -> relit le diff, rejoue la vérification (tsc / hardhat compile)
  -> si besoin, Claude in Chrome pour mesurer le rendu réel
  |
Vérification en replay localhost (moi), puis feu vert pour l'étape suivante
```

Plus de vingt dispatches : je pilote la conception, les agents exécutent.
Contraintes standard du brief : vérification (`tsc` / `compile`) avant
rapport ; API vérifiées contre les paquets installés, jamais de mémoire ; fichiers protégés listés. Rapport exigé :
fichiers touchés, décisions prises, où chaque affirmation a été vérifiée.
Nettoyage du contexte après chaque étape (/clear).

### Les grandes étapes

1. Les neuf étapes du plan, sur le `Voting.sol` de référence.
2. Durcissement du contrat : DoS supprimé, départage multi-tours, erreurs
   personnalisées, natspec française.
3. Extension factory : `Voting` clonable, `VotingFactory`, demandes
   d'inscription, routes `/` et `/vote/<adresse>`.
4. Optimisations et refactor : empaquetage du stockage, vestige retiré,
   modifier `atStatus`.
5. Déploiement : Sepolia (contrats vérifiés), puis Vercel.
6. Pagination des logs, « Mes votes » par topics, recherche par date.
7. Passe design, écran par écran : chaîne d'inscription, globe plasma,
   grammaire de menu, accueil, vues restreintes.

### Une fois l'application déployée, la passe design

Déploiement Sepolia + Vercel d'abord, travail visuel ensuite (direction en
partie 1).

- **Des artifacts pour trancher les animations** : chaîne d'électeurs et globe plasma nés d'un
  croquis papier → prototype itéré dans un artifact claude.ai (une dizaine de
  tours), curseurs intégrés pour figer les constantes de mouvement avant tout
  portage.
- **Claude in Chrome pour le rendu réel** : extension branchée sur ma vraie
  session, MetaMask connecté → l'orchestrateur mesure lui-même le DOM et se
  capture la page. Chaque écran réglé à l'œil, phase par phase.
- **Mon revirement structurel : la grammaire de menu.** La pile de cartes
  repliables grandissait à chaque phase → condamnée, remplacée par la barre
  horizontale + colonne à section unique : l'écran ne se réorganise plus,
  seul le contenu de la colonne change.

### Un piège rencontré : la limite des 10 000 blocs

Vérification volontaire en cours de route : l'application tient-elle les
plafonds RPC sur `getLogs` ? Non : un seul `getLogs` de `deploymentBlock` à
`latest` par hook → la dApp aurait cessé de lister les votes ~33 heures après
le déploiement. Tout vérifié par curl contre les RPC réels, rien tiré de la
mémoire du modèle :

- Plafond ≠ viem → politique de fournisseur, variable (thirdweb 10 000,
  publicnode 50 000).
- **Les RPC publics mentent en silence** : `publicnode` → `[]`, sans erreur,
  là où 46 logs existaient → une dApp sur RPC public peut afficher « aucun
  vote » avec aplomb. D'où le fournisseur à clé.
- Infura, mesuré : 10 000 blocs ET 10 000 résultats, moins de deux `getLogs`
  par seconde → un `Promise.all` de trois requêtes déclenche un 429.

Bug réel, correctif architectural (pagination séquentielle).

### Le débogage instrumenté

Règle tenue tout du long : mesurer avant de théoriser.

- **Lightning CSS élague les variables CSS qu'aucune règle n'utilise** : nœuds
  du globe sortis noirs → trois mesures console (variable calculée à `""`,
  comptage des `<line>`, attribut réellement écrit) → les couleurs de scène,
  en attributs SVG donc invisibles à l'optimiseur, supprimées à la
  compilation. Correctif : palette en module TypeScript.
- **`scrollHeight` ment** : un conteneur flex en `overflow:auto` ne compte pas
  le débordement de ses enfants → mesuré (dernière carte 62 px sous le bord,
  `scrollHeight === clientHeight`) là où la théorie aurait tourné en rond.
  Passage en flux bloc → scroll réglé.
- **`log.address` brut du RPC (minuscule), `log.args.*` checksummé par viem**
  : une `Map` indexée sur l'un, interrogée avec l'autre → raté silencieux.
  Diagnostiqué depuis deux captures d'écran, confirmé dans les sources de
  viem, corrigé par normalisation à l'entrée.

### D'autres pièges, payés une fois chacun

- **« Gas cap exceeded » sur un nœud local = la transaction allait revert** :
  l'estimation MetaMask échoue → forfait 21M → rejeté avant minage, la vraie
  raison enterrée. Simuler l'appel pour la lire.
- **`eth_call` sans signataire** : `msg.sender` = adresse zéro → tout getter
  `onlyVoters` revert. Correctif : paramètre `account` ; côté visiteur, le
  revert EST le signal « pas électeur ».
- **Deux copies de `@wagmi/core`** (peer dependency non bornée) → deux types
  `Config` incompatibles dans le bundle. Correctif : `overrides` npm. Leçon
  annexe : le correctif « échouait » parce que mes commandes ne s'exécutaient
  pas en silence → vérifier qu'une commande a tourné avant de re-théoriser.
- **Désinscrire un électeur sans redéployer** : `hardhat_setStorageAt` sur le
  slot du mapping → chaîne, adresse et nonces MetaMask intacts.
- **Vercel refuse les espaces dans les chemins** serverless → projet extrait
  dans son propre repo par `git subtree split`, historique conservé.
- **Ne jamais inventer la casse d'une adresse** : un checksum « à la main »
  rejeté par Sourcify → toujours `getAddress()` de viem.
- **Client public déconnecté → première chaîne de la config** : Sepolia mise
  en tête, sinon tout visiteur sans portefeuille tombait sur une erreur.
- **Rechargement à chaud décroché** : deux mesures identiques après une
  édition = serveur périmé, pas une formule fausse. `tsc` d'abord, puis
  `rm -rf .next` si l'erreur survit.
- **Hydratation Next** : jamais de `Math.random()` au rendu → les 50
  propositions synthétiques du globe d'accueil générées de façon déterministe.
- **Reown `<appkit-button>` vit dans un Shadow DOM** : aucun CSS externe ne
  l'atteint → stylable uniquement via les `themeVariables` de `createAppKit`.

### Limitations de mon environnement

Machine 8 Go, WSL2 sans plafond mémoire → les installations lourdes lancées
depuis un agent gelaient la VM, emportant la conversation en cours. Correctif :
`.wslconfig` bornant WSL2 à 5 Go → plus aucun crash. Les installations lourdes
tournent dans mon terminal, jamais dans un agent.

---

## Configuration

Variables d'environnement (`frontend/.env.local`) :

```
NEXT_PUBLIC_PROJECT_ID=<Reown project id>
NEXT_PUBLIC_RPC_URL=<URL RPC Sepolia à clé, ex. Infura>
ETHERSCAN_API_KEY=<clé Etherscan, côté serveur uniquement>
```

- `NEXT_PUBLIC_RPC_URL` : nécessairement exposée (le navigateur appelle le
  RPC) → clé Infura en lecture seule, protégée par la liste blanche d'origines
  d'Infura.
- `ETHERSCAN_API_KEY` : aucune liste blanche possible → strictement côté
  serveur, derrière une route.
