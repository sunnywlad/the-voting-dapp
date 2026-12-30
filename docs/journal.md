---
name: projet3-journal
description: "Dated journal of sunnywlad's decisions and approach on Alyra Projet 3, condensed 2026-07-16 for submission alongside the README."
metadata:
  node_type: memory
  type: project
  originSessionId: TBD
---

Journal daté des décisions et de la méthode sur [[projet3-voting-dapp]].
Condensé le 2026-07-16 (décisions, étapes, pièges ; le détail narratif est
passé dans le README) ; le fichier est soumis avec le projet. Chronologique,
append-only pour les entrées futures.

## 2026-07-12

- Cadrage : Projet 3 à construire AVEC l'IA, maîtrise d'agents de code
- Modèle d'orchestration choisi : Fable 5/Opus 4.8 orchestre (n'écrit pas le code, sauf
  correctifs courts), un sous-agent Sonnet par étape, relecture du diff +
  re-vérification (tsc / compile) par l'orchestrateur, feu vert de sunnywlad
  entre chaque étape.
- Ordre de construction : les 9 étapes du document d'architecture rédigé en
  amont.
- Étape 1 : bouton de connexion (`<appkit-button/>`).
- Piège : modal AppKit en spinner sur Hardhat → `WagmiAdapter` sans
  `transports` explicites, tout passait par le proxy RPC de Reown, incapable
  de servir une chaîne locale.
- Incident environnement : deux gels WSL2 (8 Go, pas de plafond mémoire).
  Correctif `.wslconfig` ; règle : les installations lourdes tournent dans son
  terminal, jamais dans un agent.
- Étapes 2+3 : garde de montage unique + `Voting.tsx` / page d'accueil.
- Piège : deux copies de `@wagmi/core` (peer range non bornée) → `overrides`
  npm. Le correctif « échouait » car ses commandes `!` ne s'exécutaient pas en
  silence ; vérifier qu'une commande a tourné avant de re-théoriser.
- Étape 4 : rôle. Piège `onlyVoters` : un eth_call sans signataire →
  `msg.sender` = adresse zéro → paramètre `account`, et le revert absorbé
  comme signal « pas électeur ».
- Étape 5 : pattern d'écriture unique (write → receipt → toast → refetch) ;
  rejet MetaMask et receipt `reverted` traités distinctement.
- Astuce dev : électeur désinscrit sans redéployer via `hardhat_setStorageAt`
  (slot du mapping calculé à la main), chaîne et nonces intacts.
- Étape 6 : les sept écritures restantes sur le même pattern.
- Piège : « gas limit exceeds cap » sur nœud local = la tx allait revert
  (estimation MetaMask échouée → forfait 21M) ; simuler l'appel pour lire la
  vraie raison.
- Étape 7 : listes reconstruites depuis les événements. Son refus des id
  saisis à l'aveugle → boutons de vote par carte.
- Étape 8 : matrice rôle × phase complète.
- Durcissement 1 (il a repéré le DoS de `tallyVotes` lui-même) : gagnant
  incrémental, cap 3 propositions/électeur (pas de cap global : levier de
  censure), `Voter` sur un slot, erreurs personnalisées, `ProposalRegistered`
  enrichi, requis par la spec « tout le monde consulte le résultat ».
- Durcissement 2 : départage multi-tours SANS boucle (compteur de tour +
  double mapping), MAX_ROUNDS=3 puis `resolveTie` du owner. Concept porté de
  son Projet 1, réécrit loop-free.
- Natspec intégrale, passée en français (sa demande, cohérence avec le contrat
  d'origine).
- Adaptation front : event-DB pur, comptes par tour par partitionnement des
  logs, résultat lisible sans wallet.
- Extension factory (son initiative, arbitrée avant tout code) : clones
  EIP-1167, demandes d'inscription ON-chain (son revirement une fois les coûts
  cachés du hors-chaîne exposés : persistance, SIWE, tiers de confiance),
  ownership immuable écrit main, message ≤ 140 octets event-only.
- Pièges du clone : les initialiseurs de champ ne s'exécutent pas sur un clone
  → `currentRound = 1` dans `initialize` ; implémentation neutralisée (owner =
  adresse morte) ; `createVoting` atomique (front-run fermé).
- Front factory : routes `/` et `/vote/[address]`, garde `isFromFactory`
  (anti-hameçonnage), adresse du clone décodée du receipt.

## 2026-07-13

- Replay manuel complet vérifié sur le nœud local.
- Arbitrages : message de demande on-chain (son revirement : optionnel, le
  demandeur paie) ; intitulé du vote on-chain mais event-only, jamais stocké.
- Revue du contrat ligne à ligne par sunnywlad, puis audit 4 axes commandé
  (sécurité / gas / stockage / délégation au front).
- Empaquetage du stockage : trio de tête sur un slot (1 SSTORE au lieu de 3),
  `initialize` en une écriture, bornes argumentées en natspec.
- Refactor : vestige `Proposal.voteCount` retiré du stockage,
  `WrongWorkflowStatus` + modifier `atStatus`, natspec concise (sa règle :
  pas de @dev au-delà de 3 lignes).
- Étape 9a : Sepolia déployé + vérifié (Etherscan, Blockscout, Sourcify).
  Piège : un checksum d'adresse « à la main » rejeté par Sourcify →
  `getAddress()` de viem, jamais inventer la casse.
- Étape 9b : le client public déconnecté suit la PREMIÈRE chaîne de la config
  → Sepolia mise par défaut, sinon tout visiteur sans wallet voyait l'erreur.
- Piège Vercel : les chemins de fonctions serverless refusent les espaces
  (« 6. Dapp/ ») → projet extrait dans son propre repo public par
  `git subtree split`, historique conservé.
- Production live : https://the-voting-dapp.vercel.app
- Passe design ouverte : globe plasma (son croquis papier), prototype itéré en
  artifact claude.ai (~10 tours, curseurs intégrés pour figer les constantes).
  Direction, la sienne : azur + turquoise sur fond blanc, lueur réservée aux
  scènes.
- Deux routes de conception essayées puis rejetées (chat de design Desktop,
  maquettes en artifact) → itération directe sur localhost.
- Piège Vercel bis : une police laissée à la racine du repo marche en dev et
  disparaît en prod (Root Directory = `frontend`) → copiée dans le frontend.

## 2026-07-14

- Bug de production trouvé ~15 h avant déclenchement : aucun hook ne paginait
  `getLogs` → la dApp aurait cessé de lister les votes ~33 h après le
  déploiement.
- Tout vérifié par curl, rien tiré de la mémoire du modèle : le plafond est
  une politique de fournisseur, pas viem ; les RPC publics mentent en silence
  (`[]` sans erreur là où 46 logs existaient) ; Infura mesuré : 10 000 blocs
  ET 10 000 résultats, < 2 getLogs/s (un `Promise.all` de 3 → 429).
- Décisions : accueil limité aux blocs récents + « charger les plus anciens » ;
  « Mes votes » par scan de topics + filtre `isFromFactory` OBLIGATOIRE (sans
  lui, surface de hameçonnage) ; recherche par date via pont Etherscan ; cache
  `localStorage` rejeté par lui (par visiteur, ne profite à personne).
- Asymétrie des clés : Infura exposée (allowlist d'origines), Etherscan côté
  serveur (aucune allowlist possible).
- Chantier pagination livré le jour même. Piège attrapé par SON test manuel :
  `log.address` brut vs `log.args.*` checksummé par viem → une Map qui rate en
  silence → `getAddress` à l'entrée du hook.
- Design phase 0 : la chaîne d'inscription. Son revirement : regroupement
  temporel supprimé : « le prof testera avec 3 adresses », un électeur = un
  maillon. Un écran se conçoit pour les données avec lesquelles il sera vu.
- Pièges de rendu payés : une box-shadow `inset` n'a pas de côté ; une
  rotation SVG tourne le dessin, pas sa boîte ; une grille étirée aux bords
  projette les maillons hors cadre.
- Piège serveur : deux mesures identiques après une édition = hot reload
  décroché, pas une formule fausse.
- Recherche d'électeur par date, zéro lecture de chaîne ; borne haute rabattue
  sur l'instant présent (Etherscan refuse un timestamp futur ; chercher
  AUJOURD'HUI était le seul cas qui cassait).

## 2026-07-15

- Son revirement structurel : la pile de cartes repliables condamnée (elle
  grandit à chaque phase) → grammaire de menu : barre horizontale + colonne
  d'affichage à section unique.
- Sa discipline typographique : deux rôles jamais croisés (intitulés en
  petites capitales, information en Kanit) ; une grammaire qui souffre une
  exception n'en est plus une.
- `isLoading` corrigé au fournisseur : « rien de connu encore » ≠
  « relecture » (`isFetching` vs `hasLoaded`), le clignotement des listes
  disparaît pour les cinq hooks d'un coup.
- Globe plasma porté (phase 1) : cœur = contrat, nœud = proposition, rayon =
  voix avec exposant glissant sur l'échelle (son idée) ; gagnant LU
  (`winningProposalID`), jamais calculé par le max ; état vide = filaments
  orphelins vivants.
- Sa décision : pas de plafond de longueur sur une proposition, « le gaz est
  le plafond » ; le front se protège (`trim`, `break-words`, textarea).
- Statuts 2 à 5 portés à la grammaire menu ; VoteDashboard supprimé (le globe
  EST la viz) ; canal de participation vertical (son idée) ; statut 5 :
  gagnant doré, globe à mi-vitesse.
- Piège de layout gigogne, trois causes empilées : padding global vs `100dvh` ;
  rangée de grille `auto` clippée ; un conteneur flex en `overflow:auto` ne
  compte pas le débordement de ses enfants dans `scrollHeight` → flux bloc.
  Méthode : mesurer l'élément exact, jamais croire `scrollHeight` contre
  l'œil.
- Piège rejoué : recharger le navigateur ne recompile pas ; le cache `.next`
  ment parfois → `tsc` d'abord, `rm -rf .next` si l'erreur survit.
- Nœud de genèse dans la chaîne (son idée) ; easter egg cash-cat ; toute
  mention visible de la proposition GENESIS retirée.

## 2026-07-16

- Écrans hors-vote finis. Home = globe décoratif plein cadre derrière un hero
  Ethereal en anglais (fonte demo sans accents ni chiffres). Piège
  d'hydratation évité : 50 propositions synthétiques DÉTERMINISTES, jamais de
  `Math.random()` au rendu.
- Ses corrections de grammaire visuelle : réutiliser les patrons existants
  (VoterRow) plutôt qu'inventer une card ; les liens suivent l'idiome d'action
  (Baskerville + triangle), jamais un souligné générique.
- Alignement connecté/déconnecté : tous voient l'existence des votes ;
  recherche par mot-clé supprimée (intitulé non indexé, filtre trompeur).
- Page vote restreinte : déconnecté, ou connecté ni inscrit ni propriétaire →
  le gagnant seul (la seule vue que le contrat garantit au non-inscrit).
- Commit unique `9dbcda8`, push, redéploiement Vercel.
- README réécrit : concis, énumérations, journal et memory versés dedans.
