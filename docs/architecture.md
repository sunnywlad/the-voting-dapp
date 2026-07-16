# Projet 3 : architecture de la dApp de vote

> Projet 3 — formation Alyra

---

## Sommaire

**Section 1 — L'arborescence cible**
- Le tableau de bord : chaque fichier, son état, son rôle
- Serveur ou navigateur : comment le lire dans le fichier lui-même

**Section 2 — Qui câble quoi**
- Fichier par fichier : qui l'importe, ce qu'il transporte, ce qui casse sans lui
- Quatre chaînes de bout en bout, du .env à l'écran
- Annexe : prompt du schéma de dépendances

**Section 3 — Les emboîtements**
- Cinq mécanismes qui se ressemblent et ne sont pas de même nature
- providers.tsx déplié couche par couche
- La règle générale de placement d'un provider

**Section 4 — L'ordre de construction**
- Neuf étapes, de la fin de la Phase 2 à Vercel
- Pour chacune : le livrable, la dépendance qui manquerait, la vérification

**Section 5 — Le pont contrat-frontend**
- Ce que `as const` achète, et comment viem fabrique les types
- Les alternatives, la recommandation, la discipline pour Sepolia

**Section 6 — Lectures, écritures, événements**
- Trois natures d'interaction, trois cycles de vie
- Pourquoi la Phase 5 existe : le tableau sans longueur

**Section 7 — Les cas que tu vas oublier**
- Une liste de questions à cocher, jamais de réponses

**Section 8 — Ce que regarde le correcteur**
- Ce qui sépare une soumission correcte d'une soumission médiocre

---

<div style="page-break-before: always;"></div>

## Section 1 — L'arborescence cible

Deux définitions avant de lire l'arbre. Un **composant serveur** est un composant React
exécuté uniquement dans le processus Node de Next.js, dont seul le HTML produit voyage
vers le navigateur. Un **composant client** est un composant dont le code JavaScript est
envoyé au navigateur, où il s'exécute, s'attache au HTML déjà présent, et devient
interactif ; cet attachement s'appelle l'**hydratation**.

Comment le lire dans le fichier : un fichier est client s'il porte la directive
`'use client'` en première ligne, ou s'il est importé, même indirectement, par un fichier
qui la porte. Un fichier sans directive, atteint uniquement depuis l'arbre serveur, reste
serveur. La directive marque donc une frontière, pas un fichier isolé : tout ce qui se
trouve en aval de ses imports bascule côté client avec lui.

> **Précision — un composant client est aussi rendu sur le serveur.**
> La directive `'use client'` ne signifie pas « rendu uniquement dans le navigateur ».
> Avec `ssr: true`, Next exécute une première passe de rendu de tes composants clients
> sur le serveur pour produire le HTML initial, puis le navigateur hydrate. C'est
> précisément ce double rendu qui rend possible le décalage d'hydratation de la
> Section 3.

État de chaque fichier : DÉJÀ ÉCRIT, À MODIFIER, ou À CRÉER.

### app/

`src/app/layout.tsx` — DÉJÀ ÉCRIT — serveur.
Coquille racine : fontes, metadata, montage de `<Providers>` et `<Header>` autour de
chaque page. Il existe séparément parce que Next impose cette convention de fichier.
Avec le patron `mounted` retenu pour l'hydratation (Section 3), il n'a rien à lire
dans la requête et reste tel quel. Serveur car aucune directive et il est la racine de
l'arbre ; il exporte `metadata`, interdit dans un fichier client.

`src/app/providers.tsx` — DÉJÀ ÉCRIT — client.
Empile les providers React (Wagmi, TanStack Query) et initialise AppKit. Fichier séparé
pour une seule raison : si `'use client'` était dans `layout.tsx`, toute l'application
basculerait client et les metadata seraient perdues ; isoler la frontière ici garde le
layout serveur. Avec le patron `mounted`, la pile actuelle suffit telle quelle. Client
par sa première ligne.

`src/app/page.tsx` — À MODIFIER — serveur.
La page racine ; elle se contentera de rendre `<Voting />`. Elle existe séparément par
convention Next (une route = un `page.tsx`), et rester serveur lui suffit : le contenu
interactif vit un cran plus bas. Serveur : aucune directive, atteinte par le routeur.

`src/app/globals.css` — DÉJÀ ÉCRIT — ni l'un ni l'autre, feuille de style.

### components/

`src/components/Header.tsx` — À MODIFIER — serveur.
Bandeau permanent : titre et bouton de connexion. La modification : remplacer le
`<Button>Connect</Button>` factice par `<appkit-button />`. Il peut rester serveur :
cette balise est un **custom element**, un élément HTML enregistré par du JavaScript
côté navigateur ; le serveur l'émet comme une simple balise inconnue, et le navigateur
la promeut quand `createAppKit` a tourné. Séparé du layout pour que le layout reste une
pure composition.

`src/components/NotConnected.tsx` — À CRÉER — client (par importation).
Message d'accueil quand aucun portefeuille n'est connecté. Séparé pour que `Voting.tsx`
reste une bascule lisible. Aucun hook dedans, mais importé par un fichier client, donc
livré au navigateur.

`src/components/Voting.tsx` — À CRÉER — client.
L'orchestrateur : porte la garde `mounted` puis la garde `isConnected`, dérive le
rôle, lit la phase, et distribue aux sous-composants. Séparé de `page.tsx` pour que la page reste serveur ;
c'est LE fichier où la frontière client de l'application métier commence. Client par sa
directive, obligatoire : il appelle des hooks wagmi.

`src/components/voting/PhaseBadge.tsx` — À CRÉER — client.
Affiche la phase courante en badge. Séparé car réutilisé en tête de chaque vue.

`src/components/voting/OwnerPanel.tsx` — À CRÉER — client.
Les actions du propriétaire : `addVoter`, les quatre transitions, `tallyVotes`. Séparé
parce que ce panneau entier apparaît ou disparaît selon le rôle, une seule condition au
lieu de sept.

`src/components/voting/ProposalForm.tsx` — À CRÉER — client.
Le formulaire `addProposal`. Séparé car visible pour un seul rôle pendant une seule
phase.

`src/components/voting/ProposalList.tsx` — À CRÉER — client.
La liste des propositions reconstruite depuis les événements, avec le bouton de vote
pendant la session. Séparé parce qu'il porte la logique la plus lourde du front
(Phase 5) et qu'il sert trois phases différentes.

`src/components/voting/VoterList.tsx` — À CRÉER — client.
La liste des électeurs inscrits, depuis les événements `VoterRegistered`. Séparé car
utile surtout au propriétaire pendant l'enregistrement.

`src/components/voting/Winner.tsx` — À CRÉER — client.
La proposition gagnante après `tallyVotes`, mise en avant. Séparée car c'est l'écran
final, à soigner indépendamment.

`src/components/ui/*` — DÉJÀ ÉCRIT — partagés.
Primitives shadcn (button, input, card, badge, alert, sonner). Elles existent séparément
parce que shadcn copie le code dans ton projet au lieu de l'installer en dépendance ;
tu en es propriétaire.

### hooks/

`src/hooks/useVotingRole.ts` — À CRÉER — client (les hooks n'existent que côté client).
Lit `owner`, `workflowStatus`, `getVoter(address)` et en dérive UN objet rôle. Séparé
des composants pour que la dérivation existe en un seul exemplaire : chaque composant
qui conditionne son rendu consomme le même verdict.

`src/hooks/useVotingWrite.ts` — À CRÉER — client.
Le patron d'écriture réutilisable : envoi, attente du reçu, toast, refetch. Séparé parce
que huit boutons vont l'instancier ; c'est la définition même du DRY.

`src/hooks/useProposals.ts` — À CRÉER — client.
Reconstruit la liste des propositions : `getLogs` sur `ProposalRegistered`, puis une
lecture par id. Séparé parce que la technique est la plus fragile du projet et mérite
d'être testable en isolation.

### config/, constants/, lib/

`src/config/index.ts` — DÉJÀ ÉCRIT — partagé (évalué des deux côtés).
Le `projectId`, les réseaux, le `WagmiAdapter`. Séparé de `providers.tsx` pour que la
configuration soit importable sans monter de composant. Le patron `mounted` rend le
storage par défaut (localStorage, vérifié dans la source installée de `@wagmi/core`)
suffisant : la reconnexion se rejoue entièrement côté client, le serveur n'a rien à
lire. Le `ssr: true` reste juste : il demande à wagmi de différer la lecture du
storage jusqu'au montage, exactement l'esprit du patron retenu.

`src/constants/index.ts` — DÉJÀ ÉCRIT, À MODIFIER — partagé, données inertes.
L'adresse et l'ABI, la frontière avec le backend. Séparé parce que c'est le seul fichier
que la Phase 7 réécrira. Modifications à venir : ajouter le bloc de déploiement
(Phase 5), puis passer l'adresse en table par chaîne (Phase 7).

`src/lib/utils.ts` — DÉJÀ ÉCRIT — partagé. Le `cn()` de shadcn, rien d'autre.

`.env.local` — DÉJÀ ÉCRIT — hors bundle. `NEXT_PUBLIC_PROJECT_ID`.

<div style="page-break-before: always;"></div>

## Section 2 — Qui câble quoi

### Fichier par fichier

`layout.tsx`. Importé par personne : Next l'invoque par convention de fichier, pas par
import. Il importe `providers.tsx` (un composant), `Header.tsx` (un composant),
`globals.css` (un effet de bord). Il transporte du JSX rendu. S'il disparaissait, le
build échoue immédiatement : App Router exige un layout racine.

`providers.tsx`. Importé par `layout.tsx` seul. Il importe `wagmiAdapter`, `networks`,
`projectId` depuis `config/index.ts` (des valeurs), `WagmiProvider` (un composant
fournisseur de **contexte React**, un canal qui rend une valeur lisible par tout
descendant sans la passer en prop), `QueryClient` et `QueryClientProvider` (une classe
et un composant), `createAppKit` (une fonction à effet de bord). Il transporte deux
contextes vers le bas de l'arbre. Sans lui, le premier composant appelant un hook wagmi
lève à l'exécution, au premier rendu : `useConfig must be used within WagmiProvider`.

`config/index.ts`. Importé par `providers.tsx`. Il importe `WagmiAdapter` (une classe)
et les réseaux `hardhat`, `sepolia` (des objets de configuration de chaîne). Il
transporte des valeurs : `projectId` (string), `networks` (tableau), `wagmiAdapter`
(objet portant `wagmiConfig`). Sans lui, `providers.tsx` casse au build : import
introuvable ; et si seul le `.env` manquait, c'est son `throw` qui arrête tout au
premier import, avec « Project ID is not defined ».

`constants/index.ts`. Importé par les trois hooks (et par eux seuls, si tu tiens la
discipline). Il n'importe rien. Il transporte deux valeurs typées : `contractAddress`
(un littéral `0x…`) et `contractAbi` (un tableau littéral). Sans lui, les hooks cassent
au build ; avec lui mais une adresse périmée, rien ne casse : <u>chaque lecture renvoie
du vide et chaque écriture part vers un contrat qui n'existe pas, sans erreur de
compilation nulle part</u>. C'est le fichier dont les erreurs sont les plus silencieuses.

`page.tsx`. Invoqué par le routeur, importé par personne. Il importera `Voting.tsx`.
Il transporte le point d'entrée de la route `/`. Sans lui : 404.

`Header.tsx`. Importé par `layout.tsx`. Importe `ui/button` aujourd'hui, plus rien de
notable après modification. Transporte du JSX. Sans lui, erreur de build dans le layout.

`Voting.tsx`. Importé par `page.tsx`. Importe `useAccount` (un hook), `NotConnected`,
les composants de `voting/`, `useVotingRole`. Transporte la bascule connecté/non
connecté et la distribution rôle × phase. Sans lui, la page redevient une coquille vide.

`hooks/*.ts`. Importés par `Voting.tsx` et les composants de `voting/`. Ils importent
les hooks wagmi et `constants/index.ts`. Ils transportent des valeurs réactives : un
objet rôle, une liste de propositions, une fonction d'écriture avec son état. Sans
`useVotingRole`, chaque composant referait sa propre dérivation, et elles divergeraient.

`components/voting/*`. Importés par `Voting.tsx`. Ils importent les hooks et les
primitives `ui/*`. Ils transportent chacun une vue. Sans l'un d'eux, une case de la
matrice rôle × phase devient un trou visible à l'écran.

### Chaîne a — du .env au bouton de connexion

`.env.local` → inlining au build → `src/config/index.ts` → `src/app/providers.tsx`
(`createAppKit`) → registre des custom elements du navigateur →
`src/components/Header.tsx` (`<appkit-button />`) → écran.

Au démarrage, Next lit `.env.local` dans le processus serveur. Les variables préfixées
`NEXT_PUBLIC_` subissent un **inlining** : leur valeur est recopiée littéralement dans
le bundle JavaScript au moment du build, si bien que le navigateur ne lit jamais de
variable, il lit une constante. `config/index.ts` la capture, la valide par son `throw`,
l'exporte. `providers.tsx` la passe à `createAppKit`, qui, dans le navigateur,
enregistre la balise `<appkit-button>` auprès du registre des custom elements.
`Header.tsx`, rendu côté serveur, a émis cette balise comme du HTML inerte ; quand le
bundle client s'exécute, le navigateur la promeut en bouton vivant.

La frontière serveur/client est double ici. La variable traverse au build, pas à
l'exécution : c'est pour cela que le préfixe existe, il déclare publiquement « cette
valeur partira dans le bundle ». Et l'enregistrement de la balise n'a d'effet que dans
le navigateur, le serveur n'ayant pas de registre de custom elements. Elle ne peut pas
être un cran plus haut (le layout serveur ne peut pas exécuter `createAppKit`) ni un
cran plus bas (le bouton doit exister avant tout clic, donc l'initialisation précède le
rendu de Header).

> **Piège — la variable manquante casse au build, pas à l'écran.**
> Sur Vercel, si `NEXT_PUBLIC_PROJECT_ID` n'est pas redéclarée dans le dashboard, le
> `throw` de `config/index.ts` fait <u>échouer le build entier</u>, pas seulement le
> bouton. C'est une qualité : l'erreur la plus précoce est la moins chère. Mais
> souviens-toi que la corriger exige un rebuild, pas un simple refresh.

### Chaîne b — de la config à un hook wagmi

`src/config/index.ts` (`new WagmiAdapter` → chaînes + **transports**, un transport
étant le canal réseau par lequel viem parle à un nœud RPC, ici HTTP) →
`src/app/providers.tsx` (`<WagmiProvider config={wagmiAdapter.wagmiConfig}>`) →
contexte React → `src/hooks/useVotingRole.ts` (`useReadContract`) → transport → nœud.

L'adaptateur fabrique un objet `wagmiConfig` qui sait, pour chaque chaîne déclarée, où
envoyer les requêtes. `WagmiProvider` glisse cet objet dans un contexte. Quand
`useReadContract` s'exécute dans un composant, il remonte le contexte, y trouve la
config, choisit le transport de la chaîne active, et envoie la requête.

La frontière est exactement à `providers.tsx` : un contexte React ne peut être fourni
que par un composant client, donc la frontière ne peut pas remonter dans le layout ;
et elle ne doit pas descendre plus bas, sinon une partie de l'arbre vivrait hors du
contexte et chaque hook y lèverait au premier rendu. `config/index.ts`, lui, est évalué
des deux côtés, c'est un module de valeurs, pas de composants.

### Chaîne c — de l'artefact Ignition à une lecture

`backend/ignition/deployments/chain-31337/deployed_addresses.json` (l'adresse) et
`backend/artifacts/contracts/voting.sol/Voting.json` (l'ABI) → copie manuelle →
`frontend/src/constants/index.ts` → `src/hooks/useVotingRole.ts` →
`useReadContract({ address: contractAddress, abi: contractAbi, functionName: … })`.

Aucune frontière serveur/client dans cette chaîne : des données inertes s'importent des
deux côtés. La vraie frontière est humaine, c'est la copie manuelle ; la Section 5 lui
est consacrée. Note au passage que ton adresse copiée est en minuscules quand Ignition
l'écrit avec sa casse de somme de contrôle ; viem accepte les deux, mais copier
verbatim est la discipline la moins fragile.

### Chaîne d — d'un événement au re-rendu

Transaction minée → log `ProposalRegistered` rangé dans le bloc → rien ne bouge →
`useWaitForTransactionReceipt` (dans le composant qui a écrit) passe à `isSuccess` →
refetch de `useProposals` → `getLogs` avec `parseAbiItem`, borné à `fromBlock =
deploymentBlock` → ids → `getOneProposal(id)` par id → mise à jour du cache TanStack →
re-rendu de `ProposalList.tsx`.

Le maillon central est le troisième : <u>rien ne bouge</u>. Un événement Solidity est
une écriture dans un journal, pas un signal envoyé à ton application ; personne n'est
prévenu. C'est toujours ton code qui va relire le journal, soit parce qu'une écriture
locale vient d'être confirmée, soit par sondage périodique (`useWatchContractEvent`,
qui sous le capot interroge le nœud à intervalle régulier). Le re-rendu, lui, n'arrive
que parce que le résultat atterrit dans un état React ou dans le cache TanStack ;
observer sans stocker ne re-rend rien.

Toute la chaîne est côté client ; le serveur Next a fini son travail depuis longtemps.
La frontière est en amont de la chaîne entière, et elle ne peut pas être ailleurs : le
HTML servi est figé au moment de la requête, tout ce qui vit après appartient au
navigateur.

### Schéma de dépendances

Le schéma généré est archivé à côté de ce document :

![Schéma de dépendances du frontend](./schema-dependances-frontend-vote.svg)

<div style="page-break-before: always;"></div>

## Section 3 — Les emboîtements

Ton application empile cinq mécanismes qui, dans l'éditeur, ont la même silhouette, du
JSX contenant du JSX, et qui n'ont ni la même nature, ni les mêmes règles d'ordre, ni
les mêmes pannes.

### Mécanisme 1 : les layouts Next imbriqués

`layout.tsx` enveloppe `page.tsx` sans jamais l'importer : c'est le routeur qui compose
les deux d'après la hiérarchie des dossiers. La couche externe fournit la coquille
persistante, fontes, providers, Header, qui survit aux navigations. La couche interne
ne « remonte » rien : elle est injectée dans le trou `{children}`. La dépendance descend
donc du cadre vers le contenu, et le contenu ignore son cadre.

L'ordre est déterminé par le système de fichiers, il n'est pas commutatif et tu ne peux
pas l'inverser : il n'existe aucune syntaxe pour mettre une page autour d'un layout.
C'est le seul emboîtement de la liste dont l'inversion est impossible plutôt
qu'erronée. *Le parallèle Rails est exact : `application.html.erb` et son `yield`, la
vue injectée dans le gabarit sans que la vue sache par qui elle est enveloppée.*

### Mécanisme 2 : les providers React

`WagmiProvider` et `QueryClientProvider` fournissent chacun un contexte ; les
descendants le lisent par hook (`useConfig`, `useQueryClient`), et la résolution
remonte l'arbre jusqu'au fournisseur le plus proche. La dépendance monte donc du
consommateur vers le fournisseur, l'inverse du mécanisme 1.

L'ordre entre deux providers n'importe que si l'un consomme le contexte de l'autre.
L'erreur en cas de provider manquant ou mal placé n'apparaît ni au build ni au clic
mais au premier rendu du premier consommateur : `WagmiProviderNotFoundError,
useConfig must be used within WagmiProvider`, ou côté TanStack « No QueryClient set,
use QueryClientProvider to set one ». Le build, lui, passe sans broncher : le typage ne
voit rien, la composition d'arbre est un fait d'exécution.

### Mécanisme 3 : l'emboîtement serveur/client

Un composant client peut recevoir des composants serveur dans `{children}`. La règle :
un composant client ne peut pas importer un composant serveur, mais il peut en recevoir
le rendu en prop, parce que ce rendu a déjà été calculé côté serveur et voyage comme un
paquet sérialisé, pas comme du code. La couche externe (client) fournit de
l'interactivité et des contextes ; la couche interne (serveur) fournit du contenu déjà
rendu. L'ordre n'est pas commutatif : serveur autour de client fonctionne toujours,
client autour de serveur n'est légal que par le passage en prop. L'inversion fautive,
importer du code serveur dans un fichier client, casse au build, avec une erreur de
résolution de module ou un message sur une API serveur inaccessible.

### Mécanisme 4 : la composition de hooks

`useReadContract` appelle sous lui `useConfig` et le `useQuery` de TanStack ; ton futur
`useVotingWrite` appellera `useWriteContract` et `useWaitForTransactionReceipt`. La
couche externe n'enveloppe pas du JSX mais un flux de valeurs : elle consomme les
retours des hooks internes et en expose une synthèse. L'ordre des appels au sein du
composant doit être stable d'un rendu à l'autre, jamais conditionnel ; la violation ne
casse ni au build (au mieux le linter aboie) ni au premier rendu, mais <u>au rendu où
la condition bascule</u>, avec « Rendered more hooks than during the previous render ».
C'est la panne la plus tardive et la plus déroutante des cinq mécanismes.

### Mécanisme 5 : l'initialisation à effet de bord

`createAppKit(…)` n'enveloppe rien, ne fournit aucun contexte, ne rend rien. C'est un
appel qui mute un état global, le registre des custom elements et l'état interne
d'AppKit. On le confond avec un provider parce qu'il habite le même fichier et
mentionne les mêmes objets. Sa contrainte n'est pas une position dans l'arbre mais une
sémantique d'unicité : tourner une fois par environnement JavaScript, avant le premier
rendu du bouton. Son inversion, l'appeler trop tard ou plusieurs fois, ne produit pas
de message net : un bouton qui reste inerte, ou un avertissement de double
enregistrement, au premier rendu ou au premier clic selon le cas.

### providers.tsx, déplié de l'extérieur vers l'intérieur

Ligne 1, `'use client'` : mécanisme 3. La directive marque ce module et tout ce qu'il
importe comme code client ; `config/index.ts`, importé ici, part donc aussi dans le
bundle. `{children}` y échappe parce qu'il n'est pas un import : le layout, resté
serveur, rend les enfants de son côté et les passe déjà sérialisés. La frontière suit
les imports, jamais les props.

Lignes 9 et 11, `const queryClient = new QueryClient()` puis `createAppKit(…)` à la
portée du module : mécanisme 5, deux fois. Ce code s'exécute à l'évaluation du module,
une fois par environnement, donc une fois sur le serveur pendant le rendu SSR et une
fois dans le navigateur.

Pour `createAppKit`, c'est le bon endroit : dans le corps du composant, l'appel
repartirait à chaque rendu, et le mode strict de React, qui double les rendus en
développement, doublerait l'initialisation ; il faudrait un garde-fou manuel. La portée
module donne l'unicité gratuitement. Reste un point que je te laisse vérifier dans la
documentation Reown actuelle : le comportement exact de `createAppKit` lors de
l'évaluation côté serveur (la bibliothèque se protège de l'absence de `window`, mais
c'est son affaire, pas la tienne).

Pour `new QueryClient()`, le même raisonnement a un revers. Sur le serveur, la portée
module survit d'une requête à l'autre : <u>tous les rendus SSR de tous les visiteurs
partagent la même instance, donc le même cache</u>. Ce qui est partagé, c'est la table
interne des requêtes ; entre qui, tous les utilisateurs servis par ce processus Node ;
quand ça mord, dès que tu préchargeras des données côté serveur pour les déshydrater
vers le client, les données du visiteur A pourraient fuir vers le visiteur B.
Aujourd'hui tu ne précharges rien, la faute est donc dormante, mais la forme canonique
(créer le client dans le composant, protégé par `useState` pour n'en créer qu'un par
montage) coûte une ligne et supprime la classe de bug. *En Rails tu connais ce piège
sous un autre nom : une variable de classe mutée dans un contrôleur, partagée entre
requêtes par un worker persistant.*

Lignes 26 à 30, `WagmiProvider` puis `QueryClientProvider` : mécanisme 2. L'ordre entre
les deux n'est pas forcé : aucun des deux ne consomme le contexte de l'autre, les hooks
wagmi lisent les deux contextes indépendamment. Ils sont commutatifs ; la convention
met Wagmi dehors, suis-la pour coller aux exemples, mais sache que rien ne casserait à
l'inverse. Ce qui est forcé, c'est que les deux enveloppent tout consommateur : sors un
composant à hooks de sous l'un des deux et tu récoltes l'erreur du mécanisme 2 au
premier rendu.

Reste le problème d'hydratation, mécanisme 3 à l'état pur. Tu es connecté, tu
recharges la page : le serveur, qui ne sait rien de ton portefeuille, rend « non
connecté » ; le navigateur, lui, retrouve la connexion persistée dans localStorage et
voudrait rendre « connecté » ; React compare les deux premiers rendus et proteste.
Deux remèdes existent. Le remède cookie : persister l'état dans un cookie que le
serveur lirait dans `layout.tsx` pour rendre « connecté » d'emblée. Le remède retenu
ici : le patron **mounted**, un drapeau `useState(false)` basculé à `true` dans un
`useEffect`. Un effet ne tournant jamais sur le serveur ni pendant l'hydratation, le
premier rendu client est garanti identique au rendu serveur, tous deux affichant
l'état « pas encore monté » ; la vue dépendante du portefeuille n'apparaît qu'au rendu
suivant. Le décalage n'est pas supprimé, il est déplacé après l'hydratation, là où
React ne compare plus rien.

Le prix, à connaître puisque tu l'as accepté : un battement visible d'un rendu où
l'interface portefeuille est absente, et un HTML servi qui ne contient jamais l'état
connecté. Pour une dApp entière derrière une garde de connexion, ce prix est faible,
et le patron coûte trois lignes là où le cookie en coûte quinze réparties sur trois
fichiers ; le choix est défendable. La seule discipline : UNE garde `mounted`, placée
dans `Voting.tsx`, jamais une par composant, sinon chaque écran invente son propre
battement.

> **Pour aller plus loin — la variante cookie.**
> Le jour où le battement devient inacceptable : wagmi persiste l'état dans un cookie
> (`storage: createStorage({ storage: cookieStorage })` dans le `WagmiAdapter`, car
> le défaut est localStorage, invisible du serveur) ; `layout.tsx` devient `async`,
> lit le cookie via `await headers()` (asynchrone en Next 16), le passe en prop à
> `Providers`, qui le convertit via `cookieToInitialState` et le donne à
> `WagmiProvider` en prop `initialState`. Le serveur rend alors « connecté »
> d'emblée : zéro battement, au prix de trois fichiers couplés à la forme du cookie.

### La règle générale

Devant un provider inconnu, pose trois questions. Qui consomme sa valeur ? Il doit être
au-dessus du plus haut d'entre eux, et pas plus haut : chaque étage superflu élargit le
bundle client et la surface de re-rendu. Consomme-t-il lui-même un contexte ? Alors il
va sous le fournisseur de ce contexte, c'est la seule source d'ordre entre providers.
Est-ce vraiment un provider ? Si la bibliothèque te donne une fonction d'initialisation
et non un composant, la question n'est pas « où dans l'arbre » mais « une seule fois,
et avant quoi ».

<div style="page-break-before: always;"></div>

## Section 4 — L'ordre de construction

Neuf étapes. Pour chacune : le livrable, ce qui casserait si tu la faisais trop tôt,
la vérification avant de passer à la suivante.

### Étape 1 — le vrai bouton de connexion (Phase 2)

Livrable : `<appkit-button />` dans `Header.tsx` à la place du bouton factice ; la
modale Reown s'ouvre, MetaMask se connecte sur la chaîne Hardhat.
Trop tôt : rien ne manque, `createAppKit` tourne déjà ; c'est l'étape sans dépendance.
Vérification : connexion, l'adresse tronquée s'affiche dans le bouton ; déconnexion
depuis la modale ; le réseau proposé est bien Hardhat (31337).

### Étape 2 — la garde d'hydratation (Phase 2)

Livrable : le drapeau `mounted`, un `useState(false)` basculé à `true` en `useEffect`,
gardant tout rendu dépendant du portefeuille derrière un squelette neutre.
Trop tôt : le drapeau vit dans `Voting.tsx`, que l'étape 3 crée ; en pratique les
étapes 2 et 3 s'écrivent donc ensemble, la numérotation ne sépare que les idées.
Vérification : connecte-toi, recharge la page durement ; aucun avertissement
d'hydratation en console, et le battement se limite au squelette choisi, jamais un
faux « non connecté » qui se corrige sous tes yeux.

### Étape 3 — la garde (Phase 2, fin)

Livrable : `Voting.tsx` et `NotConnected.tsx` ; `page.tsx` rend `<Voting />` ;
`useAccount().isConnected` bascule entre les deux.
Trop tôt : sans l'étape 1, tu ne peux pas faire basculer `isConnected`, donc pas
tester la branche connectée.
Vérification : les deux états s'affichent selon la connexion, et la bascule est
instantanée à la déconnexion.

### Étape 4 — les lectures et les rôles (Phase 3)

Livrable : `useVotingRole.ts` lisant `owner`, `workflowStatus`, `getVoter(address)`,
et rendant un objet unique { isOwner, isVoter, hasVoted, votedProposalId, status }.
Trop tôt : sans l'étape 3, pas d'adresse connectée fiable à comparer à `owner` ni à
passer à `getVoter` ; la valeur `address` de `useAccount` n'existe pas hors connexion.
Attention en écrivant cette étape : `getVoter` est protégé par `onlyVoters`, la
Section 6 explique pourquoi une lecture naïve échoue et ce qu'il faut y passer.
Vérification : trois comptes Hardhat, trois verdicts. Le compte 0 (déployeur) doit
sortir owner ; un compte jamais enregistré doit sortir visiteur sans faire planter la
page, la lecture `getVoter` échouant proprement.

### Étape 5 — le patron d'écriture, une seule fois (Phase 4)

Livrable : `useVotingWrite.ts` (envoi → hash → attente du reçu → toast succès ou
erreur → refetch), instancié sur `addVoter` seul, avec bouton désactivé pendant la
confirmation.
Trop tôt : sans l'étape 4, pas de panneau owner pour héberger le bouton, et surtout
rien à refetch : le patron se termine par « rafraîchis les lectures », qui doivent
exister d'abord.
Vérification : ajoute le compte 1 comme électeur ; le toast confirme ; sans recharger
la page, reconnecte-toi avec le compte 1 : son rôle doit être devenu électeur. Teste
aussi le rejet dans MetaMask : le bouton doit se réactiver, le toast dire l'échec.

### Étape 6 — les autres écritures (Phase 4)

Livrable : les quatre transitions, `tallyVotes`, `addProposal`, `setVote`, toutes
instanciées sur le même patron.
Trop tôt : sans l'étape 5, tu copierais huit fois un patron non encore éprouvé, et
chaque correction se ferait en huit exemplaires.
L'ordre entre ces instanciations est libre, elles ne dépendent pas l'une de l'autre.
Vérification : le parcours heureux complet sur le node local, du premier `addVoter` au
`tallyVotes`, avec deux électeurs et deux propositions.

### Étape 7 — les listes par événements (Phase 5)

Livrable : `deploymentBlock` ajouté à `constants/index.ts` ; `useProposals.ts`
(`getLogs` + `parseAbiItem` sur `ProposalRegistered`, puis `getOneProposal` par id) ;
même technique pour `VoterRegistered` et `Voted` ; `ProposalList.tsx` et
`VoterList.tsx` branchés dessus ; le refetch de fin d'écriture (étape 5) étendu pour
invalider aussi ces listes.
Trop tôt : sans l'étape 6, aucun événement à lister, tu vérifierais dans le vide ; et
sans compte électeur enregistré, `getOneProposal` refuse de répondre (Section 6).
Vérification : trois `addProposal`, trois cartes, ids 1, 2, 3 ; la proposition
GENESIS d'index 0 absente de la liste ; une nouvelle proposition apparaît sans
recharger la page.

> **Piège — le node Hardhat redémarré rend MetaMask fou.**
> Chaque redémarrage du node remet la chaîne à zéro : nouvelles adresses de contrat,
> nonces repartis de zéro. MetaMask, lui, garde ses compteurs : <u>tes transactions
> partent avec un nonce trop haut et restent en attente pour toujours</u>. Réflexe :
> effacer les données d'activité du compte dans les paramètres avancés de MetaMask
> après chaque redémarrage du node, et vérifier l'adresse dans `constants/index.ts`.

### Étape 8 — la matrice rôle × phase (Phase 6)

Livrable : six statuts × trois rôles, chaque case décidée ; badge de phase permanent ;
seules les actions légales rendues ; les raisons de revert remontées en toast ; le
gagnant en pleine page après le dépouillement.
Trop tôt : la matrice consomme tout, rôles (étape 4), écritures (6), listes (7) ; la
commencer avant, c'est poser des conditions sur des données qui n'existent pas encore.
Vérification : rejoue le parcours complet trois fois, une par rôle, et note à chaque
phase ce que tu vois ; toute action visible mais illégale, ou légale mais absente, est
un défaut de la matrice.

### Étape 9 — Sepolia et Vercel (Phase 7)

Livrable : déploiement Ignition sur Sepolia avec vérification Etherscan ;
`constants/index.ts` passé en table adresse et bloc par chaîne ; variables d'env
redéclarées sur Vercel ; domaine vérifié chez Reown
(`public/.well-known/walletconnect.txt`) ; l'URL `metadata` de `createAppKit` mise à
jour, elle pointe encore sur localhost.
Trop tôt : chaque itération d'UI après un déploiement Sepolia coûterait du temps de
faucet et de confirmation ; tout ce qui précède est gratuit et instantané en local.
C'est la seule raison de sa position, mais elle est suffisante.
Vérification : le parcours complet sur Sepolia depuis l'URL Vercel, avec un
portefeuille qui n'a jamais visité l'app, et le contrat lisible vérifié sur Etherscan.

Sur ton plan lui-même : l'ordre des phases est correct et les dépendances réelles le
justifient. Deux remarques seulement. La garde d'hydratation de la Phase 2 se fond
dans la création de `Voting.tsx` ; elle garde son numéro d'étape parce que l'idée est
distincte, pas parce que le geste l'est. Et ta Phase 4 et ta
Phase 5 s'entrelacent sur un point : le « refetch après confirmation » écrit en
Phase 4 devra être rouvert en Phase 5 pour invalider aussi les listes d'événements ;
prévois-le comme une retouche, pas comme une surprise.

<div style="page-break-before: always;"></div>

## Section 5 — Le pont contrat-frontend

### Ce que `as const` achète

Par défaut, TypeScript élargit : `"0x5fbd…"` est typé `string`, un tableau d'objets est
typé comme structure générique aux champs `string`. L'**assertion const** (`as const`)
interdit cet élargissement : chaque littéral garde son type littéral exact, et l'objet
devient `readonly` en profondeur.

Sur l'adresse, le gain est immédiat : le paramètre `address` des fonctions viem exige
le type gabarit `` `0x${string}` ``. Un `string` élargi n'y est pas assignable, le
littéral figé l'est. Sans `as const`, erreur de compilation à chaque usage.

Sur l'ABI, le gain est le cœur du système. viem embarque un interpréteur de types qui
lit ton ABI au niveau des types, pas à l'exécution : si le tableau est littéral, le
compilateur connaît chaque `name`, chaque `inputs`, chaque `outputs`. C'est ainsi que
`useReadContract` autocomplète `functionName` avec exactement tes treize fonctions, que
`args` exige un `` `0x${string}` `` pour `getVoter`, et que le retour de
`getOneProposal` sort typé `{ description: string; voteCount: bigint }`. Élargis l'ABI
et tout cela s'effondre en silence : `functionName` accepte n'importe quelle chaîne,
les retours deviennent `unknown`. <u>Le code compile encore, il a seulement cessé de te
protéger.</u>

*Le parallèle : c'est le schéma SQL qui engendre les modèles. En Rails, ActiveRecord
lit la base et fabrique les attributs à l'exécution ; ici viem lit l'ABI et fabrique
les types à la compilation. Même idée, un contrat de structure unique dont tout
découle, mais déplacée du runtime vers le compilateur.*

### Les alternatives

Importer le JSON d'artefact directement : séduisant, zéro copie ; mais TypeScript
élargit les types des imports JSON, et une assertion const ne s'applique pas à un
import. Tu garderais le comportement à l'exécution et perdrais toute l'inférence
ci-dessus. Disqualifié pour cette seule raison.

Un fichier de types généré à la main : réinventer l'inférence que viem donne
gratuitement. Disqualifié.

La CLI wagmi (`@wagmi/cli` avec son plugin Hardhat) : elle lit tes artefacts et génère
elle-même le fichier TypeScript avec `as const`, adresses par chaîne comprises. C'est
la version industrialisée de ce que tu fais à la main, la copie devient une commande.

Ma recommandation pour ce projet : garde la copie manuelle. Un seul contrat, un ABI qui
ne changera plus (le contrat est imposé et déjà déployé), deux déploiements au total :
l'outillage coûterait plus à installer et à comprendre que les deux copies qu'il
t'épargnerait. La CLI devient le bon choix dès que les ABIs bougent encore ou que les
contrats se multiplient, retiens-la pour Downtown BTC.

> **Pour aller plus loin — la CLI wagmi comme contrat d'interface.**
> Dans une équipe, le fichier généré joue le rôle d'un schéma partagé : le backend
> recompile, la CLI régénère, le front voit les changements en erreurs de compilation
> plutôt qu'en bugs d'exécution. C'est exactement le service qu'un fichier
> `schema.rb` te rendait, transposé à la frontière contrat-frontend.

### Ce qui casse en Phase 7

`contractAddress` est aujourd'hui une valeur unique, celle du node local. Après le
déploiement Sepolia, trois issues possibles, deux mauvaises. Remplacer la valeur :
l'app ne marche plus en local, tu perds ton banc d'essai. Garder deux fichiers et
commenter l'un : la recette classique du déploiement de la mauvaise adresse. La bonne :
une table indexée par identifiant de chaîne, `{ 31337: {address, block}, 11155111:
{address, block} }`, et les hooks choisissent l'entrée via `useChainId`. Le bloc de
déploiement suit l'adresse dans la même entrée : ils sont nés ensemble, ils changent
ensemble.

La discipline en trois lignes : ne jamais éditer l'ABI à la main, toujours recopier
depuis l'artefact après recompilation ; adresse et bloc de déploiement mis à jour dans
le même commit ; et après tout redéploiement local, vérifier l'adresse d'abord, avant
de chercher tout autre bug, c'est la cause silencieuse numéro un.

<div style="page-break-before: always;"></div>

## Section 6 — Lectures, écritures, événements

### Lire

Une lecture (`workflowStatus`, `owner`, `getVoter`, `getOneProposal`,
`winningProposalID`) passe par **eth_call** : le nœud exécute la fonction localement,
sans transaction, sans gas payé, sans signature, et répond en quelques millisecondes.
Le portefeuille n'est pas sollicité, aucune fenêtre ne s'ouvre.

wagmi enveloppe cet appel dans une **requête TanStack Query** : le résultat est rangé
dans un cache sous une **clé de requête**, un identifiant construit à partir de
l'adresse, du nom de fonction, des arguments et de la chaîne. Deux composants qui
lisent la même chose partagent la même entrée de cache et le même appel réseau. Le
cycle de vie côté UI : `isPending` au premier chargement, puis `data`, puis
rafraîchissements silencieux. Mais rien ne se rafraîchit tout seul après une écriture :
le cache ne sait pas que la chaîne a changé, c'est toi qui invalides ou refetch.

<u>Le piège spécifique à TON contrat : `getVoter` et `getOneProposal` portent le
modificateur `onlyVoters`.</u> Or, dans un eth_call, il n'y a pas de signataire : par
défaut, `msg.sender` vaut l'adresse zéro, qui n'est électeur de rien. La lecture naïve
<u>revert donc pour tout le monde, y compris un électeur dûment enregistré</u>. La
parade : ces lectures doivent déclarer au nom de qui elles s'exécutent, via le
paramètre `account` de `useReadContract`, alimenté par l'adresse connectée. Point à
vérifier dans la documentation wagmi v3 au moment de l'écrire : le nom exact du
paramètre, mais le mécanisme, un eth_call peut spécifier son `from`, est une constante
d'Ethereum. Deux conséquences en cascade : le visiteur non enregistré verra ces
lectures échouer, et cet échec EST ton signal « pas électeur », à traiter comme une
donnée, pas comme un bug ; et le propriétaire non enregistré comme électeur ne peut
tout simplement pas lire la liste des propositions, décide consciemment ce que son
écran affiche.

### Écrire

Une écriture traverse deux acteurs distincts. Le **client public** parle au nœud RPC
en lecture ; le **client de portefeuille** demande à MetaMask de signer. wagmi les
sépare aussi : `useWriteContract` déclenche la signature et rend un **hash**,
l'identifiant de la transaction, preuve d'envoi et de rien d'autre.
`useWaitForTransactionReceipt` prend ce hash et interroge le nœud jusqu'au **reçu**,
le compte rendu d'inclusion dans un bloc.

Le cycle complet côté UI, chaque état étant visible à l'utilisateur : repos ; fenêtre
MetaMask ouverte (l'utilisateur peut signer ou rejeter, le rejet est une erreur à
attraper, pas un crash) ; hash obtenu, confirmation en cours, bouton désactivé ; reçu
obtenu. Et le reçu lui-même a deux issues : `status: success`, ou <u>`status:
reverted`, la transaction minée, le gas payé, et l'état inchangé</u> ; un `require` du
contrat a refusé. Minée ne veut pas dire réussie.

Voilà pourquoi une transaction ne peut pas être traitée comme une lecture : elle est
asynchrone en profondeur (des secondes, pas des millisecondes), payante, refusable à
deux étages (le portefeuille, puis le contrat), et son résultat n'est pas une valeur de
retour, `setVote` ne te renvoie rien, mais un changement d'état que seules de nouvelles
lectures constateront. D'où la fin obligée du patron : écrire, attendre le reçu, puis
relire. Ajoute la possibilité, rare mais réelle, de **réorganisation**, un bloc
abandonné par le réseau au profit d'une branche concurrente, emportant ta transaction
« confirmée » ; sur Sepolia une confirmation suffit pour un projet d'école, mais c'est
la raison pour laquelle les protocoles sérieux en attendent plusieurs.

*La connexion : une lecture est un `SELECT`, une écriture est un job en file d'attente,
pas un `INSERT` synchrone. Tu ne connais ni la date d'exécution, ni l'issue, avant
d'avoir consulté le résultat du job. Le hash est ton identifiant de job Sidekiq.*

### Les événements, et pourquoi ta Phase 5 doit exister

Regarde le contrat : `proposalsArray` est un tableau privé, sans getter public, sans
fonction de longueur. `getOneProposal(id)` existe, mais pour appeler « donne-moi la
proposition i » encore faut-il savoir combien il y en a. L'information « la liste des
propositions » existe dans l'état du contrat et n'est simplement pas exposée. Les
événements sont la sortie de secours : chaque `addProposal` a émis `ProposalRegistered`
avec l'id créé, donc le journal des événements contient, par construction, la liste
exacte des ids.

Un événement Solidity est un **log** : une écriture dans un journal annexe du bloc,
moins chère que le stockage, inaccessible au contrat lui-même, faite pour les
observateurs extérieurs. `getLogs` interroge ce journal : tu lui donnes la signature de
l'événement, décrite par `parseAbiItem`, et une plage de blocs, il rend les
occurrences décodées.

```ts
const logs = await client.getLogs({ address: contractAddress,
  event: parseAbiItem('event ProposalRegistered(uint256 proposalId)'),
  fromBlock: deploymentBlock })
```

La borne `fromBlock` n'est pas une politesse. Partir de `0n` demande au nœud de
balayer toute l'histoire de la chaîne ; en local c'est invisible, sur Sepolia les RPC
publics <u>plafonnent la plage interrogeable et rejettent ou tronquent la requête</u>.
Le contrat n'existant pas avant son bloc de déploiement, tout ce qui précède est du
balayage garanti stérile. D'où la constante `deploymentBlock` à côté de l'adresse.

Le coût de la technique, pour être honnête : une requête `getLogs`, plus une lecture
`getOneProposal` par id (groupables via `useReadContracts`, qui les envoie en lot), et
une logique de rafraîchissement à ta charge. C'est le prix du choix du contrat, qui a
économisé un getter ; le front paie la différence.

> **Piège — GENESIS, la proposition fantôme.**
> `startProposalsRegistering` pousse une proposition « GENESIS » à l'index 0 <u>sans
> émettre ProposalRegistered</u>. Ta liste reconstruite par événements commencera donc
> à l'id 1, ce qui est plutôt une grâce ; mais GENESIS existe bel et bien dans le
> contrat, elle est votable par id direct, et si personne ne vote, `winningProposalID`
> vaut 0 : <u>le dépouillement couronne GENESIS</u>. Ton écran de gagnant doit savoir
> quoi dire ce jour-là.

> **Précision — observer un événement ne re-rend rien.**
> Il n'y a pas de push : le nœud ne prévient personne. `useWatchContractEvent` sonde
> le journal à intervalle régulier, et même lui ne fait que t'appeler avec les
> nouveaux logs ; tant que tu ne ranges pas le résultat dans un état React ou que tu
> n'invalides pas une requête du cache, l'écran ne bouge pas. Le re-rendu vient
> toujours d'un changement d'état React, jamais de la chaîne elle-même. Pour ce
> projet, le refetch après confirmation d'écriture couvre tes propres actions ; le
> sondage ne sert qu'à voir les actions des autres.

<div style="page-break-before: always;"></div>

## Section 7 — Les cas que tu vas oublier

Des questions, pas des réponses. Coche quand tu as tranché, en connaissance de cause,
et vérifié sur le node local quand c'est vérifiable.

- [ ] Portefeuille non connecté : que rend chaque composant, et `NotConnected` suffit-il
  quand la déconnexion survient en pleine session plutôt qu'à l'arrivée ?
- [ ] Portefeuille sur mainnet alors que l'app attend Sepolia : quel hook te le dit,
  qu'affiches-tu, et que proposes-tu à l'utilisateur pour corriger en un clic ?
- [ ] Changement de compte en cours de session : lesquelles de tes clés de requête
  contiennent l'adresse, et donc lesquelles se rafraîchissent seules ; lesquelles ne la
  contiennent pas et resteront fausses ?
- [ ] Utilisateur non enregistré comme électeur : que renvoie exactement chacune de tes
  lectures pour lui, et ton UI distingue-t-elle « pas électeur » de « erreur réseau » ?
- [ ] Quand `useReadContract` appelle `getVoter`, qui est `msg.sender` côté contrat si
  tu ne précises rien, et qu'as-tu passé pour que `onlyVoters` laisse passer ?
- [ ] Le propriétaire n'est pas forcément électeur : peut-il lire la liste des
  propositions dans ton UI, et qu'a-t-il à l'écran pendant le vote ?
- [ ] Transaction rejetée dans MetaMask : dans quel état atterrit ton patron
  d'écriture, le bouton se réactive-t-il, et que dit le toast ?
- [ ] Transaction minée mais revert : quel champ du reçu le distingue du succès, et ton
  toast de « succès » le vérifie-t-il avant de féliciter ?
- [ ] Électeur ayant déjà voté : le bouton de vote existe-t-il encore, et si oui,
  attrapes-tu le revert ou l'empêches-tu en amont grâce à `hasVoted` ?
- [ ] Propriétaire tentant `addVoter` après la clôture des inscriptions : bouton caché,
  bouton désactivé, ou revert expliqué ; qu'as-tu choisi et pourquoi ?
- [ ] Zéro proposition (hors GENESIS) au dépouillement : que vaut `winningProposalID`,
  et que titre ton écran de gagnant ?
- [ ] Égalité au dépouillement : laquelle gagne, vu la comparaison stricte de la boucle
  du contrat, et le dis-tu à l'utilisateur ?
- [ ] GENESIS : votable par id direct ? absente de ta liste ? que se passe-t-il si elle
  gagne ?
- [ ] L'état du contrat change pendant que ta page est ouverte (le propriétaire avance
  la phase depuis un autre navigateur) : comment ta page l'apprend-elle, et au bout de
  combien de temps ?
- [ ] Double clic sur un bouton d'envoi : qu'est-ce qui empêche concrètement deux
  transactions, et l'as-tu vérifié en cliquant vite ?
- [ ] Rechargement de page en plein workflow : que restaure wagmi depuis localStorage,
  que re-fetches-tu, que montre la garde `mounted` pendant ce temps, et l'utilisateur
  retrouve-t-il exactement l'écran qu'il a quitté ?
- [ ] Node Hardhat redémarré : pourquoi MetaMask envoie-t-il des transactions qui ne
  confirment jamais, et quel est ton geste de réparation ?
- [ ] Les ids de proposition sont des `bigint` : où les convertis-tu pour l'affichage,
  et où une conversion précoce te ferait-elle perdre la précision ou l'égalité stricte ?
- [ ] Ton refetch après écriture couvre-t-il aussi les listes reconstruites par
  événements, ou seulement les lectures directes ?
- [ ] `NEXT_PUBLIC_PROJECT_ID` absent sur Vercel : à quel moment exact le sauras-tu, et
  qui le verra ?
- [ ] Sur Sepolia, ton `getLogs` depuis le bloc de déploiement restera-t-il sous les
  plafonds de plage du RPC public que tu utilises ?
- [ ] Une description de proposition très longue, ou vide côté ancien état : que fait
  ta carte, et le `require` du contrat sur la chaîne vide te protège-t-il vraiment de
  tout ?
- [ ] Deux onglets ouverts avec deux comptes différents : quel état partagent-ils
  (localStorage, cache), et est-ce cohérent ?

<div style="page-break-before: always;"></div>

## Section 8 — Ce que regarde le correcteur

Le contrat étant fourni, la note ne se joue pas sur Solidity : elle se joue sur la
maîtrise visible de la frontière chaîne-interface. Voici ce qui, sur ce projet précis,
sépare le correct du médiocre.

La soumission médiocre se reconnaît en trois minutes : tout le code dans `page.tsx`,
une forêt de conditions imbriquées, des boutons visibles pour tous les rôles qui
revert sans explication, des lectures jamais rafraîchies après écriture (l'électeur
ajouté n'apparaît qu'au rechargement manuel), GENESIS affichée brute dans la liste, un
crash console quand le portefeuille est sur la mauvaise chaîne, et une démo qui ne
marche qu'en local. Chacun de ces défauts est un symptôme du même mal : l'étudiant a
fait fonctionner le chemin heureux et s'est arrêté là.

La soumission correcte montre, dans l'ordre où un correcteur les rencontre :

Le déploiement d'abord, car c'est la porte d'entrée : une URL Vercel qui marche, un
contrat Sepolia vérifié sur Etherscan, un README qui donne l'adresse, la chaîne, et le
mode d'emploi en trois lignes. Un correcteur qui doit cloner et déployer pour évaluer
commence irrité.

La matrice rôle × phase, ensuite, car c'est le cœur de la consigne : six statuts, trois
rôles, aucune action illégale visible, aucune action légale manquante, la phase
courante affichée en permanence. C'est ce que ce projet évalue vraiment ; le reste est
véhicule.

La tenue sous friction, car c'est là que les candidats se départagent : chaque écriture
a un état d'attente visible, le rejet MetaMask et le revert du contrat produisent des
messages distincts et lisibles, la mauvaise chaîne est détectée et corrigeable en un
clic, le rechargement en pleine session ne débranche pas l'utilisateur. Un correcteur
d'Alyra clique précisément là où ça fait mal : il votera deux fois, il ajoutera un
électeur au mauvais moment, il changera de compte.

L'architecture, enfin, car elle se lit dans l'arborescence avant même le code : une
dérivation de rôle unique, un patron d'écriture unique instancié huit fois, la liste
des propositions par événements bornés au bloc de déploiement. Ces trois choix disent
« je comprends pourquoi », les mêmes fonctionnalités en copier-coller disent « j'ai
fait marcher ».

Et vérifie la consigne officielle sur les livrables annexes, vidéo de démonstration
comprise le cas échéant : le meilleur front du monde perd des points sur un livrable
manquant, et c'est le seul point de cette section que ton code ne peut pas rattraper.
