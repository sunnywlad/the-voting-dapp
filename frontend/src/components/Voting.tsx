'use client'

import { useEffect, useMemo, useState } from "react"
import type { ReactElement, ReactNode } from "react"
import { useAccount, useReadContract } from "wagmi"
import { useQueryClient } from "@tanstack/react-query"
import type { Address } from "viem"
import { Alert, AlertDescription } from "@/components/ui/alert"
import LoadingCard from "@/components/LoadingCard"
import AddVoter from "@/components/AddVoter"
import AdminPanel from "@/components/AdminPanel"
import VoterPanel from "@/components/VoterPanel"
import VotePanel from "@/components/VotePanel"
import ProposalList from "@/components/ProposalList"
import VoterList, { Chevron } from "@/components/VoterList"
import Winner from "@/components/Winner"
import RequestRegistration from "@/components/RequestRegistration"
import RegistrationRequests from "@/components/RegistrationRequests"
import RegistrationChain from "@/components/RegistrationChain"
import PlasmaGlobe from "@/components/PlasmaGlobe"
import ParticipationCanal from "@/components/ParticipationCanal"
import VoterSearch from "@/components/VoterSearch"
import ProposalSearch from "@/components/ProposalSearch"
import SectionLabel from "@/components/SectionLabel"
import SectionMenu, { type SectionEntry, type SectionId } from "@/components/SectionMenu"
import { CollapseGroup } from "@/components/CollapseGroup"
import { useVotingRole } from "@/hooks/useVotingRole"
import { useProposals } from "@/hooks/useProposals"
import { useVoters } from "@/hooks/useVoters"
import { useRegistrationRequests } from "@/hooks/useRegistrationRequests"
import { subjectLabel } from "@/lib/utils"
import { PALETTE } from "@/lib/palette"
import { contractAbi } from "@/constants"

// Une transaction addVoter signée mais pas encore minée n'a pas de ghost
// définitif : un rejet ou un revert ne déclenche aucun événement observable
// ici, donc sans purge par âge, l'adresse resterait dans l'anneau pour
// toujours. 90 s est largement au-delà d'un temps de bloc Sepolia normal
// (~12 s), donc ne coupe jamais une confirmation légitime en vol.
const IN_FLIGHT_TIMEOUT_MS = 90_000

type VotingProps = {
  votingAddress: Address
  deploymentBlock: bigint
  // Intitulé libre du vote, décodé par VoteRoute depuis le même log
  // VotingCreated que deploymentBlock (pas d'appel RPC dédié ici).
  subject: string
}

const Voting = ({ votingAddress, deploymentBlock, subject }: VotingProps) => {
  // Garde d'hydratation unique de l'application : tant que le composant n'est
  // pas monté côté client, on affiche un squelette neutre, jamais un état
  // "non connecté" qui se corrigerait ensuite sous les yeux de l'utilisateur.
  const [mounted, setMounted] = useState(false)
  const { address, isConnected } = useAccount()
  const queryClient = useQueryClient()
  const {
    isOwner,
    owner,
    isVoter,
    hasVoted,
    votedProposalId,
    proposalsCount,
    status,
    statusLabel,
    currentRound,
    awaitingOwnerTieBreak,
    isLoading,
    refetch,
  } = useVotingRole(votingAddress)
  const proposalsQuery = useProposals(votingAddress, deploymentBlock)
  const votersQuery = useVoters(votingAddress, deploymentBlock)
  const registrationRequestsQuery = useRegistrationRequests(votingAddress, deploymentBlock)

  // Lecture publique du gagnant (aucun wallet requis), pour que le résultat vu
  // par un visiteur déconnecté n'allume qu'UN nœud d'or sur le globe. On lit
  // `winningProposalID` comme le fait PlasmaGlobe lui-même, et on ne l'active
  // qu'en phase 5 (dépouillé) : hors de là il n'y a pas de gagnant à montrer.
  const winnerIdQuery = useReadContract({
    address: votingAddress,
    abi: contractAbi,
    functionName: "winningProposalID",
    query: { enabled: status === 5 },
  })
  const publicWinnerId =
    winnerIdQuery.data !== undefined ? Number(winnerIdQuery.data) : undefined

  // Ids des propositions déposées PAR électeur (clé lowercased) : sert aux
  // nouveaux critères de recherche (VoterSearch) et à l'affichage du détail
  // (VoterList/VoterRow). Dérivé de proposalsQuery.proposals déjà en
  // mémoire, aucune lecture de chaîne supplémentaire.
  const depositIdsByProposer = useMemo(() => {
    const map = new Map<string, number[]>()
    for (const p of proposalsQuery.proposals) {
      const key = p.proposer.toLowerCase()
      const ids = map.get(key) ?? []
      ids.push(p.id)
      map.set(key, ids)
    }
    return map
  }, [proposalsQuery.proposals])

  // Adresses dont l'addVoter a été SIGNÉ mais pas encore confirmé : la chaîne
  // d'inscription (RegistrationChain) les affiche dans l'anneau en gris avant
  // même le reçu. AddVoter/RegistrationRequests appellent `onSubmitted` juste
  // avant leur `write`, donc dès la signature, pas après confirmation.
  const [inFlight, setInFlight] = useState<{ address: Address; at: number }[]>([])

  const handleSubmitted = (address: Address) => {
    setInFlight((current) => [...current, { address, at: Date.now() }])
  }

  // Deux façons de sortir de l'anneau : succès (l'adresse apparaît dans
  // votersQuery.voters après refetch, cf. AddVoter/RegistrationRequests) ou
  // échec silencieux (transaction rejetée ou revert : aucun événement
  // n'arrive jamais, donc purge par âge après IN_FLIGHT_TIMEOUT_MS pour ne
  // pas laisser un point fantôme indéfiniment).
  useEffect(() => {
    if (inFlight.length === 0) return
    const registered = new Set(votersQuery.voters.map((v) => v.toLowerCase()))
    const now = Date.now()
    setInFlight((current) => {
      const next = current.filter(
        (entry) =>
          !registered.has(entry.address.toLowerCase()) && now - entry.at < IN_FLIGHT_TIMEOUT_MS
      )
      return next.length === current.length ? current : next
    })
  }, [votersQuery.voters, inFlight.length])

  // La purge par âge ci-dessus ne se redéclenche qu'au succès (nouveau
  // votersQuery.voters) : sans horloge propre, un échec silencieux ne serait
  // jamais réévalué (aucun événement ne redéclenche l'effet). Un tick léger,
  // aucun RPC, suffit à revérifier périodiquement l'âge des entrées en vol.
  useEffect(() => {
    if (inFlight.length === 0) return
    const id = setInterval(() => {
      const now = Date.now()
      setInFlight((current) => current.filter((entry) => now - entry.at < IN_FLIGHT_TIMEOUT_MS))
    }, 10_000)
    return () => clearInterval(id)
  }, [inFlight.length])

  // Composition explicite des refetch : une écriture réussie (setVote,
  // addProposal, addVoter, transition de phase...) doit rafraîchir le rôle
  // ET les listes reconstruites depuis les events, sans quoi une nouvelle
  // proposition, un nouvel électeur ou une nouvelle demande n'apparaîtrait
  // qu'au reload. Pas d'abonnement aux events (watch) : on garde le pattern
  // refetch de l'Étape 5/6, désormais élargi à quatre sources.
  const refetchAll = () => {
    refetch()
    proposalsQuery.refetch()
    votersQuery.refetch()
    registrationRequestsQuery.refetch()
    // Les détails d'électeur (useVoterDetails) vivent dans des VoterRow montés
    // à la demande : leur refetch ne peut pas être composé explicitement ici.
    // On invalide donc leurs entrées de cache par correspondance partielle sur
    // la clé wagmi (['readContract', { functionName: 'getVoter', ... }]) :
    // seules les requêtes actives (lignes dépliées) refetchent immédiatement.
    queryClient.invalidateQueries({
      queryKey: ["readContract", { functionName: "getVoter" }],
    })
  }

  const hasRequested = Boolean(
    address &&
      registrationRequestsQuery.requests.some(
        (r) => r.requester.toLowerCase() === address.toLowerCase()
      )
  )

  // Demandes d'enregistrement EN ATTENTE : les demandes moins celles déjà
  // enregistrées — une demande jamais "consommée" par addVoter reste dans les
  // logs (RegistrationRequested n'est jamais retiré côté contrat), donc sans
  // ce retranchement une demande déjà approuvée réapparaîtrait comme
  // "en attente". Calculé UNE SEULE FOIS ici (useMemo) plutôt que dans chacun
  // des deux composants qui en avaient besoin (RegistrationRequests,
  // RegistrationChain) : mêmes entrées, même dérivation, un seul endroit qui
  // la porte.
  const pendingRequests = useMemo(() => {
    const registeredLower = new Set(votersQuery.voters.map((v) => v.toLowerCase()))
    return registrationRequestsQuery.requests.filter(
      (r) => !registeredLower.has(r.requester.toLowerCase())
    )
  }, [registrationRequestsQuery.requests, votersQuery.voters])
  const pendingRequestsCount = pendingRequests.length

  // Owner et électeur ne s'excluent pas côté contrat (l'owner peut s'inscrire
  // lui-même) : les deux mentions coexistent donc dans le bandeau.
  const roleLabel =
    [isOwner && "Propriétaire", isVoter && "Électeur"].filter(Boolean).join(" · ") || "Visiteur"

  // Le bandeau n'affiche "..." que tant que la phase est réellement inconnue :
  // pendant un refetch (retour de focus sur l'onglet, React Query rejoue ses
  // lectures), `isLoading` repasse à vrai alors que la donnée est en cache —
  // s'y fier ferait clignoter phase et rôle à chaque retour sur la page.
  const isUnknown = status === undefined

  // Section choisie dans le SectionMenu des phases 1-2. `undefined` signifie
  // "aucun choix explicite encore fait" : on ne fige PAS le défaut dans la
  // valeur initiale du useState, car `isVoter` arrive de façon asynchrone
  // (faux tant que le rôle n'est pas lu) — un `useState("proposals")` figé au
  // premier rendu resterait sur ce choix même une fois l'électeur reconnu.
  // En laissant `selectedSection` à `undefined` tant que l'utilisateur n'a
  // rien cliqué, la section EFFECTIVE (calculée ci-dessous à chaque rendu)
  // suit `isVoter` dès qu'il se met à jour, sans jamais écraser un choix déjà
  // fait.
  const [selectedSection, setSelectedSection] = useState<SectionId | undefined>(undefined)
  // Proposition « mise en avant » : le clic sur le triangle d'un nœud du globe
  // (PlasmaGlobe) bascule la colonne de droite vers la section PROPOSITIONS et
  // lui remet cet id, que ProposalList fait défiler jusqu'à lui et souligne
  // d'une bordure azur. `undefined` = aucune mise en avant.
  const [focusedProposalId, setFocusedProposalId] = useState<number | undefined>(undefined)
  // Colonne de droite en plein écran : les sections À LISTE (propositions,
  // électeurs, recherche) peuvent déborder ; un triangle vers la gauche étend
  // alors le tiers en pleine largeur et masque le globe, pour tout voir d'un
  // coup. Préférence collante d'une section-liste à l'autre, sans effet sur
  // Déposer/Phases (qui ne sont pas des listes).
  const [listFullWidth, setListFullWidth] = useState(false)
  // Grammaire du SectionMenu + scène globe, partagée par les phases 1
  // (dépôt), 2 (propositions figées, vote pas encore ouvert), 3 (vote, tours
  // de départage compris), 4 (vote clos, départage owner éventuel) et 5
  // (dépouillé, résultat). `undefined` (lecture asynchrone du statut) ne
  // matche aucune des cinq, donc `isMenuLayout` reste faux tant que le
  // statut n'est pas connu.
  const isMenuLayout =
    status === 1 || status === 2 || status === 3 || status === 4 || status === 5
  // Déposer n'a de sens qu'en phase 1 (dépôt des propositions) : en phase 2,
  // les propositions sont figées, l'entrée doit disparaître du menu ET ne
  // jamais devenir la section effective.
  const canDeposit = status === 1 && isVoter
  // Voter n'a de sens qu'en phase 3 (VotingSessionStarted) pour un électeur :
  // "vote" est le pendant symétrique de "deposit" (phase 1), retour arrière
  // sur le bouton "Voter" par carte qui vivait dans ProposalList.
  const canVote = status === 3 && isVoter
  // Départage n'a de sens qu'en phase 4, tour MAX_ROUNDS épuisé toujours à
  // égalité, et seulement pour l'owner (seul habilité à appeler resolveTie) :
  // un électeur ou simple visiteur connecté n'a rien à choisir, cf. l'avis
  // posé plus bas dans le bandeau pour son cas.
  const canTieBreak = status === 4 && awaitingOwnerTieBreak && isOwner
  // Résultat n'a de sens qu'en phase 5 (VotesTallied), ouvert à tout connecté.
  const canResult = status === 5
  // Ajouter (owner) et Demander (connecté ni owner ni électeur) n'ont de sens
  // qu'en phase 0 (RegisteringVoters) : addVoter/requestRegistration revert
  // hors de cette phase côté contrat (cf. AddVoter/RequestRegistration).
  const canAddVoter = status === 0 && isOwner
  const canRequestRegistration = status === 0 && !isOwner && !isVoter
  // Demandes (owner) : même garde que RegistrationRequests, section à
  // information plutôt qu'action de tête.
  const canSeeRequests = status === 0 && isOwner
  // Propositions n'existe qu'à partir de la phase 1 : en phase 0 aucune
  // proposition n'est encore possible, l'entrée disparaît du menu ET ne peut
  // jamais devenir la section effective.
  const showProposals = isMenuLayout

  // Structure UNIQUE qui porte l'ordre d'affichage, les libellés et les
  // compteurs du menu : avant, cet ordre et cette liste de conditions étaient
  // écrits une seconde fois dans SectionMenu.tsx (recalcul du même défaut à
  // partir de huit props `show*`) — un seul tableau, une seule vérité, le
  // menu se contente de le filtrer et de le rendre. L'ordre ci-dessous EST
  // l'ordre d'affichage du menu (addvoter, request, deposit, vote, tiebreak,
  // result, proposals, voters, requests, search) ; les booléens `can*`
  // au-dessus, avec leurs commentaires de garde, restent la référence
  // documentant pourquoi chaque section n'a de sens que dans telle phase —
  // le tableau ne fait que les consommer.
  const sections: SectionEntry[] = [
    { id: "addvoter", label: "Ajouter", visible: canAddVoter },
    { id: "request", label: "Demander", visible: canRequestRegistration },
    {
      id: "deposit",
      label: "Déposer",
      visible: canDeposit,
      count: proposalsCount ?? 0,
    },
    {
      id: "vote",
      label: "Voter",
      visible: canVote,
      count: hasVoted && votedProposalId !== undefined ? `#${votedProposalId}` : undefined,
    },
    { id: "tiebreak", label: "Départage", visible: canTieBreak },
    { id: "result", label: "Résultat", visible: canResult },
    {
      id: "proposals",
      label: "Propositions",
      visible: showProposals,
      count: proposalsQuery.proposals.length,
    },
    { id: "voters", label: "Électeurs", visible: true, count: votersQuery.entries.length },
    { id: "requests", label: "Demandes", visible: canSeeRequests, count: pendingRequestsCount },
    { id: "search", label: "Rechercher", visible: true },
  ]

  // Défaut : la PREMIÈRE entrée visible du tableau, "requests" et "search"
  // exclus (ces deux-là ne sont jamais un défaut — la cascade d'origine ne
  // les retournait jamais, ce ne sont pas des actions de proue). Les six
  // premières entrées (addvoter, request, deposit, vote, tiebreak, result)
  // s'excluent mutuellement (aucune phase ne rend deux de leurs gardes vraies
  // à la fois), puis proposals, puis voters : l'ordre du tableau reproduit
  // exactement cette cascade. "voters" est TOUJOURS visible, donc il y a
  // toujours un défaut — le `?? "voters"` ci-dessous ne se déclenche jamais
  // en pratique, il ne fait que satisfaire TypeScript sur le typage de
  // `.find`.
  const defaultSection: SectionId =
    sections.find((s) => s.visible && s.id !== "requests" && s.id !== "search")?.id ?? "voters"

  // Filet de sécurité : une section mémorisée peut ne plus être valable pour
  // le rôle courant (ex. "deposit" choisi puis perte du rôle électeur après
  // un changement de compte connecté, ou passage de la phase 1 à la phase 2,
  // ou "vote" choisi puis sortie de la phase 3, ou "tiebreak"/"result" choisi
  // puis changement de phase ou de rôle, ou "addvoter"/"request"/"requests"
  // choisi puis sortie de la phase 0 ou perte du rôle qui l'autorisait) — on
  // retombe alors sur le défaut de la phase plutôt que de laisser la colonne
  // vide, ce qui n'est jamais permis en phases 0-5. Remplace l'ancien filet à
  // huit cas écrits à la main : la visibilité vit maintenant dans le tableau,
  // il suffit de la consulter.
  const effectiveSection: SectionId =
    selectedSection !== undefined && sections.find((s) => s.id === selectedSection)?.visible
      ? selectedSection
      : defaultSection

  // Sections à liste, seules éligibles au plein écran (Déposer/Ajouter/Demander
  // sont des formulaires, Départage/Résultat des panneaux owner/public). Le
  // plein écran n'a de sens qu'en phases 0-5, où la scène (chaîne ou globe)
  // occupe les deux tiers de gauche.
  const isListSection =
    effectiveSection === "proposals" ||
    effectiveSection === "voters" ||
    effectiveSection === "search" ||
    effectiveSection === "requests"
  const showFullWidth = (status === 0 || isMenuLayout) && listFullWidth && isListSection

  // Le plein écran ne survit pas à un passage par une section SANS liste
  // (Déposer, Phases : l'animation y reprend le dessus). Sans ce reset, revenir
  // ensuite sur une liste rouvrirait le plein écran alors que l'écran montrait
  // l'animation — la bascule doit suivre ce qui est VISIBLE, pas une préférence
  // fossile. Deux listes qui se suivent, elles, gardent le plein écran (aucun
  // passage par une non-liste, donc pas de reset).
  useEffect(() => {
    if (!isListSection) setListFullWidth(false)
  }, [isListSection])

  useEffect(() => {
    setMounted(true)
  }, [])

  // Le surlignage d'une proposition (venu du triangle du globe) est FUGACE : il
  // s'efface au prochain clic n'importe où. L'écouteur n'est posé qu'une fois le
  // surlignage établi, donc au rendu QUI SUIT le clic du triangle — ce clic-là
  // ne le déclenche pas, seul le suivant l'efface. Poser un nouveau surlignage
  // (autre triangle) repasse par ce même cycle sans double-nettoyage.
  useEffect(() => {
    if (focusedProposalId === undefined) return
    const clear = () => setFocusedProposalId(undefined)
    document.addEventListener("click", clear)
    return () => document.removeEventListener("click", clear)
  }, [focusedProposalId])

  if (!mounted) {
    return (
      <main className="mx-auto mt-16 max-w-md">
        <LoadingCard />
      </main>
    )
  }

  // Vue RESTREINTE, partagée par deux publics distincts : le visiteur
  // déconnecté ET le connecté qui n'est ni owner ni électeur. Aucun d'eux ne
  // voit le DÉROULÉ d'un vote en cours (ni phase, ni propositions) ; seul le
  // résultat d'un vote dépouillé (status 5) leur est ouvert — le spec exige que
  // "tout le monde consulte le résultat", il n'exige pas d'exposer le déroulé.
  // La lecture reste publique (useReadContract sans `account`), c'est bien
  // l'affichage qui est restreint, pas la chaîne. Le seul point qui varie entre
  // les deux publics est le texte de l'avis « vote en cours » (`ongoingNotice`),
  // la vue de résultat (status 5) est identique pour les deux. Fonction de rendu
  // pure (aucun hook) : tous les hooks restent inconditionnels plus haut.
  const renderRestrictedView = (ongoingNotice: ReactNode): ReactElement => {
    // Vote dépouillé (status 5) : le résultat est public. On reprend la
    // DISPOSITION de la colonne connectée (globe à gauche, panneau Winner à
    // droite) mais avec MOINS d'information — une seule entrée de menu
    // « Résultat », aucune section de déroulé, aucun canal de participation.
    // Le globe n'allume que le gagnant (winnerOnly), Winner reçoit la liste
    // complète pour en résoudre le détail.
    if (status === 5) {
      const winnerOnly =
        publicWinnerId !== undefined
          ? proposalsQuery.proposals.filter((p) => p.id === publicWinnerId)
          : []
      return (
        <main className="mt-10">
          {/*
            Le résultat est public, son intitulé aussi — un résultat sans son
            sujet serait illisible.
          */}
          <h1 className="px-4 text-3xl leading-tight break-words text-foreground sm:px-6">
            {subjectLabel(subject)}
          </h1>
          {/*
            Bandeau minimal réduit à l'unique entrée « Résultat », dessinée
            comme une entrée ACTIVE du SectionMenu : le libellé ne change
            jamais d'apparence, seul le filet cyan sous lui la marque. Non
            interactive — le public restreint n'a aucune autre section à
            atteindre.
          */}
          <nav className="mt-8 px-4 sm:px-6">
            <span
              className="inline-flex items-baseline gap-2 border-b-2 pb-1"
              style={{ borderColor: PALETTE.cyan }}
            >
              <SectionLabel>Résultat</SectionLabel>
            </span>
          </nav>
          {/*
            Deux colonnes (empilées sur mobile) : globe aux deux tiers à
            gauche, panneau Winner au tiers à droite. Un seul panneau ne déborde
            jamais, donc aucune machinerie de hauteur/scroll de la colonne
            connectée n'est nécessaire.
          */}
          <div className="mt-6 px-4 sm:px-6 lg:grid lg:grid-cols-[2fr_1fr] lg:gap-4">
            <div className="min-w-0">
              <PlasmaGlobe
                proposals={winnerOnly}
                status={status}
                currentRound={currentRound}
                awaitingOwnerTieBreak={awaitingOwnerTieBreak}
                eligibleProposalIds={proposalsQuery.eligibleProposalIds}
                tiedLeaderIds={proposalsQuery.tiedLeaderIds}
                owner={owner}
                account={undefined}
                votingAddress={votingAddress}
                isError={proposalsQuery.isError}
                refetch={proposalsQuery.refetch}
                onFocusProposal={() => {}}
              />
            </div>
            <div className="mt-6 lg:mt-0">
              <Winner
                votingAddress={votingAddress}
                proposals={proposalsQuery.proposals}
                panel
                totalVotes={proposalsQuery.currentRoundTotalVotes}
              />
            </div>
          </div>
        </main>
      )
    }
    // Vote en cours (ou statut encore inconnu pendant le chargement) : on
    // accuse réception de la page sans rien révéler du déroulé (ni phase, ni
    // propositions). L'avis n'apparaît qu'une fois le statut lu et non-5 ;
    // tant qu'il charge, un état neutre (rien) plutôt qu'un avis clignotant.
    return (
      <main className="mt-10">
        {!isLoading && status !== undefined && (
          <div className="mx-auto mt-6 max-w-md">
            <Alert>
              <AlertDescription>{ongoingNotice}</AlertDescription>
            </Alert>
          </div>
        )}
      </main>
    )
  }

  // Sans portefeuille, un visiteur ne voit RIEN d'un vote en cours : seul le
  // résultat dépouillé lui est ouvert, cf. renderRestrictedView.
  if (!isConnected) {
    return renderRestrictedView(
      "Ce vote est en cours. Connectez votre portefeuille pour le consulter ; son résultat sera public une fois le dépouillement effectué."
    )
  }
  // Connecté mais ni owner ni électeur, sur un vote PASSÉ l'inscription
  // (status >= 1) : même vue restreinte — le contrat ne garantit au non-inscrit
  // que la vue du vainqueur. status 0 EXCLU (il peut encore demander à
  // s'inscrire, cf. la branche phase 0), status undefined EXCLU (on ne
  // restreint pas tant que le rôle/statut ne sont pas lus).
  if (status !== undefined && status !== 0 && !isVoter && !isOwner) {
    return renderRestrictedView(
      "Vous n'êtes pas électeur de ce vote. Son résultat sera public une fois le dépouillement effectué."
    )
  }

  // Phase 0 (inscription) ET phases 1-3 (dépôt, dépôt figé, puis vote) partagent
  // la même disposition : la scène à GAUCHE sur les deux tiers d'écran (la
  // chaîne d'inscription pour la 0, le globe plasma pour les 1-3), l'information
  // à DROITE sur un tiers. Un seul booléen porte cette bascule pour que le
  // bandeau et la grille de contenu restent accordés : les faire diverger
  // romprait l'alignement des colonnes entre les deux grilles empilées.
  // Équivalent à `status === 0 || status === 1 || status === 2 || status === 3`,
  // écrit à partir d'`isMenuLayout` pour ne pas répéter la liste des phases.
  const isSceneLayout = status === 0 || isMenuLayout

  return (
    // Colonne flex haute d'un écran (lg uniquement) : le bandeau reste fixe en
    // haut, la grille de scène remplit le reste et c'est la SEULE colonne de
    // droite qui défile — jamais la page entière. `overflow-hidden` scelle ça.
    // Remplace l'ancien plafond `calc(100vh - 13rem)` de la colonne, fragile :
    // il devinait la distance haut-de-colonne (qui varie avec la hauteur du
    // bandeau), ici la hauteur dispo se déduit du viewport, sans constante.
    // Sur mobile (hors lg) : flux normal, la page défile comme avant.
    // Hauteur = 100dvh MOINS le `pb-24` (6rem) que le <body> réserve au pied de
    // page fixe : main(100dvh-6rem) + pb-body(6rem) = 100dvh pile, sinon la
    // somme dépasse le viewport et la page défile de 96 px (le piège trouvé).
    <main className="lg:flex lg:h-[calc(100dvh-6rem)] lg:flex-col lg:overflow-hidden">
      {/*
        Bandeau de vote : l'intitulé et le statut (phase, rôle, vote émis) sur
        une seule barre, tout en haut de la page et non collante — c'est le
        pied de page (Header) qui est désormais fixe, pas elle. L'ombre azur
        qui la marquait venait du header au-dessus d'elle : elle la porte
        maintenant elle-même, en `inset` par le haut, pour que la lumière tombe
        toujours sur son arête supérieure.
      */}
      <div
        className={`relative grid grid-cols-1 items-baseline gap-x-6 gap-y-3 border-t border-[#1a5cb0] px-4 py-3 sm:px-6 lg:shrink-0 ${
          isSceneLayout
            ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,33vw)]"
            : "lg:grid-cols-[minmax(0,33vw)_minmax(0,1fr)]"
        }`}
      >
        {/*
          Une lame invisible posée JUSTE AU-DESSUS du bandeau, hors du cadre :
          elle n'a aucun fond, seule son ombre se voit, et cette ombre tombe sur
          le bandeau exactement comme celle du header tombait autrefois — même
          déclaration que le pied de page, au signe de l'offset près. Une ombre
          `inset` posée sur le bandeau lui-même ne conviendrait pas : elle cerne
          la boîte entière, et son arête basse, sur toute la largeur de l'écran,
          trace la cassure qu'on cherche justement à effacer.
        */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-40 h-40 shadow-[0_10px_28px_-8px_rgba(26,92,176,0.35)]"
        />
        <h1 className="text-3xl leading-tight break-words text-foreground">
          {subjectLabel(subject)}
        </h1>
        {/* px-4 : le retrait interne d'une Card (--card-spacing). Sans lui, le
            bloc de statut colle au bord de sa colonne quand la carte des
            électeurs, elle, est rentrée de 16 px — les deux ne s'aligneraient
            pas. */}
        {/* Bloc de statut en DEUX rangées : l'identité du vote (Phase, Rôle) sur
            la première, l'ACTION de l'owner (transition de phase) sur la sienne,
            toujours en dessous et jamais soudée à la ligne Rôle. La colonne fait
            33vw : selon la longueur du libellé de phase, Phase+Rôle tiennent sur
            une ligne (« Session de vote ») ou débordent (« Fin de la session de
            vote »), mais le bouton, lui, reste déterministe — la disposition ne
            change plus d'une phase à l'autre, contrairement au flex unique
            précédent où le bouton se collait à Rôle dès que la phase raccourcissait
            de peu la première ligne. */}
        <div className="flex flex-col gap-y-2 px-4 font-serif">
          {/* Le libellé nomme, la valeur informe : Kanit sur la valeur seule,
              Libre Baskerville partout ailleurs. */}
          <div className="flex flex-wrap items-baseline gap-x-10 gap-y-1">
            <div>
              <SectionLabel className="mr-2">Phase</SectionLabel>
              <span className="value-kanit">{isUnknown ? "…" : statusLabel}</span>
            </div>
            <div>
              <SectionLabel className="mr-2">Rôle</SectionLabel>
              <span className="value-kanit">{isUnknown ? "…" : roleLabel}</span>
            </div>
          </div>
          {/*
            « Gestion des phases » a quitté le SectionMenu (un intitulé de menu
            entier pour un seul bouton) : la transition de phase de l'owner se
            pose désormais ICI, dans la ligne de statut, en mode `bandeau`
            (aucune Card, aucun en-tête — juste le bouton). Le cas départage
            (status 4 && awaitingOwnerTieBreak) reste hors bandeau, cf.
            AdminPanel. Phase 0 comprise (`isSceneLayout` plutôt que
            `isMenuLayout`) : « Démarrer l'enregistrement des propositions »
            rejoint ici le même geste que les transitions des phases 1-4, la
            carte AdminPanel a quitté la colonne de droite de la phase 0.
          */}
          {isOwner && isSceneLayout && (
            <AdminPanel
              votingAddress={votingAddress}
              status={status}
              awaitingOwnerTieBreak={awaitingOwnerTieBreak}
              tiedLeaderIds={proposalsQuery.tiedLeaderIds}
              proposals={proposalsQuery.proposals}
              refetch={refetchAll}
              bandeau
            />
          )}
        </div>
        {/*
          Menu de section, phases 0-5 : second rang du MÊME `<div>` grid que le
          reste du bandeau (`lg:col-span-2` pour couvrir les deux colonnes),
          sans bordure ni ombre qui le séparerait de ce qui précède — seule
          l'arête `border-t` tout en haut du bandeau reste marquée. La
          sélection remplace ici la pile de cartes repliables des autres
          phases (phase 0 comprise depuis sa conversion à cette grammaire).
        */}
        {isSceneLayout && (
          <div className="lg:col-span-2">
            <SectionMenu
              // Le menu ne filtre plus lui-même sur la visibilité : on ne lui
              // passe que les entrées déjà visibles, dans l'ordre du tableau
              // ci-dessus — il n'a qu'à les rendre.
              sections={sections.filter((s) => s.visible)}
              selected={effectiveSection}
              defaultId={defaultSection}
              onSelect={setSelectedSection}
            />
          </div>
        )}
        {/*
          Tour de départage (status 3, currentRound >= 2) : l'avis vivait dans
          ProposalList (CardContent), il migre ici car la carte n'a plus
          d'en-tête en mode panneau (phases 1-3) — sans en-tête, un avis
          niché dans le corps de la section PROPOSITIONS/VOTER se manquerait
          facilement si l'utilisateur regarde d'abord le globe. Posé en second
          rang du bandeau, SOUS le SectionMenu plutôt qu'au-dessus : il qualifie
          la phase déjà nommée par "Phase" et par l'entrée "Voter" du menu,
          il ne doit donc pas précéder ces deux repères.
        */}
        {status === 3 && currentRound !== undefined && currentRound >= 2 && (
          <div className="lg:col-span-2">
            <Alert>
              <AlertDescription>
                Tour de départage {currentRound}/3 : seules les propositions à égalité du tour
                précédent sont votables.
              </AlertDescription>
            </Alert>
          </div>
        )}
        {/*
          Owner absent + tour MAX_ROUNDS toujours à égalité (status 4) : la
          décision est entre les mains de l'owner (resolveTie, section «
          Départage » du menu, réservée à lui — cf. `canTieBreak`), les autres
          connectés n'ont rien à faire d'autre qu'attendre. Même emplacement
          que l'avis de tour de départage ci-dessus (second rang du bandeau,
          sous le SectionMenu).
        */}
        {status === 4 && awaitingOwnerTieBreak && !isOwner && (
          <div className="lg:col-span-2">
            <Alert>
              <AlertDescription>
                Le dernier tour de départage reste à égalité, en attente du choix du propriétaire.
              </AlertDescription>
            </Alert>
          </div>
        )}
      </div>
      {/*
        Phase 0 et phases 1-2 : la scène à GAUCHE sur les deux tiers d'écran
        (la chaîne d'inscription pour la 0 ; pour les 1-2, le globe plasma),
        l'information à DROITE (électeurs enregistrés, puis les panneaux
        d'action). Les autres phases gardent la grammaire inverse : l'état du
        vote à gauche sur un tiers, les actions à droite. Les composants
        eux-mêmes restent gatés sur `status`, la grille ne fait que répartir.
      */}
      {/*
        Groupe d'accordéon UNIQUE pour toute la page : Propositions, Tableau
        de bord, Électeurs et Recherche vivent chacune dans une branche de
        layout différente (status 0, 1-2, ou 3..5) et ne partagent aucun
        parent commun plus étroit que cette grille — sans ce contexte
        partagé, ouvrir "Propositions" ne pourrait pas refermer "Électeurs".
      */}
      <CollapseGroup>
        <div
          className={`mt-8 grid grid-cols-1 gap-6 px-4 sm:px-6 lg:min-h-0 lg:flex-1 lg:grid-rows-[minmax(0,1fr)] ${
            showFullWidth
              ? "" // colonne de droite en plein écran : une seule colonne, pas de globe
              : isSceneLayout
                ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,33vw)]"
                : "lg:grid-cols-[minmax(0,33vw)_minmax(0,1fr)]"
          }`}
        >
        {isSceneLayout ? (
          <>
            {/*
              La scène : la chaîne d'inscription en phase 0, le globe plasma
              dans les phases 1-5. Purement présentationnelle (aucun getLogs
              propre au globe), toutes les données viennent des hooks déjà
              appelés ici (proposalsQuery, useVotingRole, useAccount,
              votersQuery, registrationRequestsQuery). Le SectionMenu à droite
              change la section affichée, jamais cette zone.
            */}
            {/* Scène masquée en plein écran (chaîne ou globe) : la liste
                occupe alors toute la largeur. Pour le globe, son démontage
                suspend en outre son poll de 10 s, ce qui est voulu — le plein
                écran est un mode de LECTURE d'une longue liste, pas de veille
                sur les dépôts des autres. Le canal de participation (phases 3
                à 5) partage ce même sort : posé à gauche du globe, il n'a plus
                de scène à border quand elle disparaît. */}
            {!showFullWidth &&
              (status === 0 ? (
                <RegistrationChain
                  entries={votersQuery.entries}
                  owner={owner}
                  requests={registrationRequestsQuery.requests}
                  pendingRequests={pendingRequests}
                  inFlight={inFlight.map((entry) => entry.address)}
                  isLoading={votersQuery.isLoading || registrationRequestsQuery.isLoading}
                  isError={votersQuery.isError || registrationRequestsQuery.isError}
                  refetch={refetchAll}
                  votingAddress={votingAddress}
                  deploymentBlock={deploymentBlock}
                />
              ) : (
                <div className="flex w-full items-stretch gap-3">
                  {(status === 3 || status === 4 || status === 5) && (
                    <ParticipationCanal
                      votedCount={proposalsQuery.currentRoundTotalVotes}
                      totalVoters={votersQuery.voters.length}
                    />
                  )}
                  {/* `min-w-0` : sans lui, un enfant flex garde sa largeur
                      intrinsèque comme plancher et déborderait de la rangée au lieu
                      de céder la place au canal — le SVG interne du globe est en
                      `width: 100%`, il a besoin que CE conteneur, pas lui-même,
                      porte la contrainte de largeur. */}
                  {/* Le rognage du bas VIDE du globe (aspect-[9/4] + overflow-hidden,
                      mesuré : le contenu du SVG s'arrête à ~59 % de sa boîte 5/3.4)
                      ne vit PLUS ici : il est descendu DANS PlasmaGlobe, autour du
                      seul <svg>, pour que le popover d'un nœud échappe à
                      l'overflow-hidden qui le coupait. */}
                  <div className="min-w-0 flex-1">
                    <PlasmaGlobe
                      proposals={proposalsQuery.proposals}
                      status={status}
                      currentRound={currentRound}
                      awaitingOwnerTieBreak={awaitingOwnerTieBreak}
                      eligibleProposalIds={proposalsQuery.eligibleProposalIds}
                      tiedLeaderIds={proposalsQuery.tiedLeaderIds}
                      owner={owner}
                      account={address}
                      votingAddress={votingAddress}
                      isError={proposalsQuery.isError}
                      refetch={proposalsQuery.refetch}
                      onFocusProposal={(id) => {
                        setSelectedSection("proposals")
                        setFocusedProposalId(id)
                      }}
                    />
                  </div>
                </div>
              ))}
            {/*
              Colonne unique de droite : exactement UNE section à la fois, en
              mode panneau (pas d'en-tête répété, corps toujours visible), au
              lieu de la pile de cartes repliables des autres phases. Le
              SectionMenu du bandeau porte déjà le nom et le compte de chaque
              section — DÉPOSER, VOTER, AJOUTER, DEMANDER, DEMANDES et PHASES
              (Départage) y sont tous atteints par le menu, jamais montés
              hors de cette colonne.
            */}
            <div
              className={`w-full space-y-6 ${
                // Bloc normal (`space-y-6`), PAS `flex flex-col` : un conteneur
                // flex en `overflow:auto` calcule mal sa hauteur défilable, ses
                // enfants débordent visuellement (mesuré : 62 px sous le bord)
                // sans que `scrollHeight` les compte, donc AUCUN scroll. En flux
                // bloc, le débordement nourrit `scrollHeight` et le scroll
                // s'enclenche.
                // Zone de défilement PROPRE de la colonne de droite : sans elle,
                // une longue liste (beaucoup de propositions/électeurs) fait
                // défiler TOUTE la page, alors que le globe (et le canal de
                // participation) doivent rester FIXES à gauche. La hauteur
                // n'est plus devinée (`calc(100vh - 13rem)`, qui supposait une
                // distance haut-de-colonne fixe) : la grille est bornée au
                // viewport par le `<main>` en flex-col (lg), la colonne stretch
                // à cette hauteur bornée et `min-h-0` la laisse rétrécir sous
                // son contenu pour que `overflow-y-auto` défile DEDANS. Écarté
                // en plein écran (`showFullWidth`) : la colonne pleine largeur
                // défile DE MÊME dans sa propre boîte — la page ne défile plus
                // jamais (`main` en `overflow-hidden`), sinon la liste plein
                // écran serait clippée sans pouvoir la parcourir.
                // `lg:pb-4` : une marge basse DANS la zone de défilement, pour
                // que la dernière carte ne soit pas flush contre l'arête de clip
                // (son bord bas s'y faisait rogner) et que tout débordement même
                // infime déclenche franchement le scroll plutôt que de rester un
                // sous-pixel invisible.
                "min-h-0 lg:overflow-y-auto lg:pb-4"
              }`}
            >
              {/*
                Bascule plein écran des listes PROPOSITIONS / ÉLECTEURS : un
                triangle vers la GAUCHE étend la colonne sur toute la largeur (il
                pousse par-dessus le globe), un triangle vers la DROITE la rend au
                tiers. En plein écran, un titre en Libre Baskerville précède le
                triangle. La section RECHERCHER a sa PROPRE bascule, posée sous
                chaque champ de recherche (cf. ProposalSearch/VoterSearch) : elle
                n'apparaît que quand une recherche a des résultats.
              */}
              {/* Ce toggle de tête de colonne sert PROPOSITIONS et ÉLECTEURS
                  (entrer et sortir du plein écran). Pour RECHERCHER, il
                  n'apparaît qu'en plein écran, comme SORTIE : l'ENTRÉE, elle, se
                  fait par la bascule posée sous chaque recherche à résultats (cf.
                  ProposalSearch/VoterSearch) — mais cette bascule-là disparaît en
                  plein écran, d'où ce filet de sortie ici, seul moyen de revenir
                  au tiers quand aucune recherche n'a de résultat. */}
              {(effectiveSection === "proposals" ||
                effectiveSection === "voters" ||
                effectiveSection === "requests" ||
                (effectiveSection === "search" && showFullWidth)) && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setListFullWidth((v) => !v)}
                    aria-pressed={showFullWidth}
                    aria-label={
                      showFullWidth
                        ? "Réduire la liste au tiers d'écran"
                        : "Afficher la liste en plein écran"
                    }
                    className="cursor-pointer p-1"
                  >
                    <Chevron open={false} direction={showFullWidth ? "right" : "left"} />
                  </button>
                  {/* Titre À DROITE du triangle, en Libre Baskerville, seulement
                      en plein écran et pour les listes nommées (pas la recherche,
                      dont les résultats sont un sous-ensemble filtré). */}
                  {showFullWidth && effectiveSection !== "search" && (
                    <h2 className="font-serif text-xl text-foreground">
                      {effectiveSection === "proposals"
                        ? "Toutes les propositions"
                        : effectiveSection === "requests"
                          ? "Toutes les demandes"
                          : "Tous les électeurs"}
                    </h2>
                  )}
                </div>
              )}
              {effectiveSection === "deposit" && canDeposit && (
                <VoterPanel
                  votingAddress={votingAddress}
                  status={status}
                  hasVoted={hasVoted}
                  votedProposalId={votedProposalId}
                  proposalsCount={proposalsCount}
                  refetch={refetchAll}
                  panel
                />
              )}
              {/*
                Ajouter (owner, phase 0 uniquement — cf. `canAddVoter`) : même
                grammaire que Déposer/Voter, en mode panneau.
              */}
              {effectiveSection === "addvoter" && canAddVoter && (
                <AddVoter
                  votingAddress={votingAddress}
                  status={status}
                  refetch={refetchAll}
                  onSubmitted={handleSubmitted}
                  panel
                />
              )}
              {/*
                Demander (connecté ni owner ni électeur, phase 0 uniquement —
                cf. `canRequestRegistration`) : le composant se replie sur
                l'accusé de réception une fois la demande envoyée
                (`hasRequested`), cf. RequestRegistration.
              */}
              {effectiveSection === "request" && canRequestRegistration && (
                <RequestRegistration
                  votingAddress={votingAddress}
                  status={status}
                  hasRequested={hasRequested}
                  refetch={refetchAll}
                  panel
                />
              )}
              {/*
                Demandes (owner, phase 0 uniquement — cf. `canSeeRequests`) :
                section à INFORMATION comme Électeurs/Rechercher, éligible au
                même plein écran qu'elles (cf. `isListSection`).
              */}
              {effectiveSection === "requests" && canSeeRequests && (
                <RegistrationRequests
                  votingAddress={votingAddress}
                  status={status}
                  pending={pendingRequests}
                  isError={registrationRequestsQuery.isError}
                  refetch={refetchAll}
                  onSubmitted={handleSubmitted}
                  panel
                />
              )}
              {effectiveSection === "proposals" && (
                <ProposalList
                  votingAddress={votingAddress}
                  status={status}
                  currentRound={currentRound}
                  proposals={proposalsQuery.proposals}
                  isLoading={proposalsQuery.isLoading}
                  isError={proposalsQuery.isError}
                  isVoter={isVoter}
                  hasVoted={hasVoted}
                  votedProposalId={votedProposalId}
                  eligibleProposalIds={proposalsQuery.eligibleProposalIds}
                  refetch={refetchAll}
                  focusedProposalId={focusedProposalId}
                  panel
                  multiColumn={showFullWidth}
                  totalVotes={proposalsQuery.currentRoundTotalVotes}
                />
              )}
              {effectiveSection === "vote" && canVote && (
                <VotePanel
                  votingAddress={votingAddress}
                  status={status}
                  hasVoted={hasVoted}
                  votedProposalId={votedProposalId}
                  proposalIds={proposalsQuery.proposals.map((p) => p.id)}
                  eligibleProposalIds={proposalsQuery.eligibleProposalIds}
                  currentRound={currentRound}
                  refetch={refetchAll}
                  panel
                />
              )}
              {effectiveSection === "voters" && (
                <VoterList
                  votingAddress={votingAddress}
                  currentRound={currentRound}
                  entries={votersQuery.entries}
                  isLoading={votersQuery.isLoading}
                  isError={votersQuery.isError}
                  refetch={refetchAll}
                  panel
                  multiColumn={showFullWidth}
                  depositIdsByProposer={depositIdsByProposer}
                />
              )}
              {/*
                RECHERCHER empile les deux cartes de recherche, chacune gardant
                son propre libellé statique (panel mode) pour que l'utilisateur
                sache laquelle il consulte — aucune des deux n'est un "onglet"
                de plus, elles sont simplement co-affichées. En phase 0
                (`showProposals` faux), aucune proposition n'existe encore :
                ProposalSearch ne se monte pas, seule VoterSearch reste.
              */}
              {effectiveSection === "search" && (
                <>
                  {showProposals && (
                    <ProposalSearch
                      votingAddress={votingAddress}
                      status={status}
                      proposals={proposalsQuery.proposals}
                      isVoter={isVoter}
                      hasVoted={hasVoted}
                      votedProposalId={votedProposalId}
                      eligibleProposalIds={proposalsQuery.eligibleProposalIds}
                      refetch={refetchAll}
                      panel
                      multiColumn={showFullWidth}
                      fullWidth={showFullWidth}
                      onToggleFullWidth={() => setListFullWidth((v) => !v)}
                      totalVotes={proposalsQuery.currentRoundTotalVotes}
                    />
                  )}
                  <VoterSearch
                    votingAddress={votingAddress}
                    currentRound={currentRound}
                    entries={votersQuery.entries}
                    status={status}
                    votersCurrentRound={proposalsQuery.votersCurrentRound}
                    depositIdsByProposer={depositIdsByProposer}
                    panel
                    multiColumn={showFullWidth}
                    fullWidth={showFullWidth}
                    onToggleFullWidth={() => setListFullWidth((v) => !v)}
                  />
                </>
              )}
              {/*
                Départage (status 4, tour MAX_ROUNDS épuisé toujours à
                égalité, owner uniquement — cf. `canTieBreak`) : mêmes props
                que le bandeau, en mode panneau (choix listés sans Card ni
                en-tête, la section « Départage » du menu nomme déjà l'écran).
              */}
              {effectiveSection === "tiebreak" && canTieBreak && (
                <AdminPanel
                  votingAddress={votingAddress}
                  status={status}
                  awaitingOwnerTieBreak={awaitingOwnerTieBreak}
                  tiedLeaderIds={proposalsQuery.tiedLeaderIds}
                  proposals={proposalsQuery.proposals}
                  refetch={refetchAll}
                  panel
                />
              )}
              {/*
                Résultat (status 5, VotesTallied) : ouvert à tout connecté, cf.
                `canResult`. Même composant que l'usage public de la branche
                déconnecté (Voting.tsx, plus haut), en mode panneau ici.
              */}
              {effectiveSection === "result" && canResult && (
                <Winner
                  votingAddress={votingAddress}
                  proposals={proposalsQuery.proposals}
                  panel
                  totalVotes={proposalsQuery.currentRoundTotalVotes}
                />
              )}
            </div>
          </>
        ) : (
          <LoadingCard className="mx-auto w-full max-w-md" />
        )}
        </div>
      </CollapseGroup>
    </main>
  )
}

export default Voting
