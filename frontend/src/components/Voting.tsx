'use client'

import { useEffect, useState } from "react"
import { useAccount } from "wagmi"
import { useQueryClient } from "@tanstack/react-query"
import type { Address } from "viem"
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import NotConnected from "@/components/NotConnected"
import AddVoter from "@/components/AddVoter"
import AdminPanel from "@/components/AdminPanel"
import VoterPanel from "@/components/VoterPanel"
import ProposalList from "@/components/ProposalList"
import VoterList from "@/components/VoterList"
import Winner from "@/components/Winner"
import RequestRegistration from "@/components/RequestRegistration"
import RegistrationRequests from "@/components/RegistrationRequests"
import VoteDashboard from "@/components/VoteDashboard"
import { useVotingRole } from "@/hooks/useVotingRole"
import { useProposals } from "@/hooks/useProposals"
import { useVoters } from "@/hooks/useVoters"
import { useRegistrationRequests } from "@/hooks/useRegistrationRequests"
import { shortAddress, subjectLabel } from "@/lib/utils"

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

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted) {
    return (
      <main className="mx-auto mt-16 max-w-md">
        <Card className="animate-pulse">
          <CardHeader>
            <CardTitle>Chargement...</CardTitle>
          </CardHeader>
        </Card>
      </main>
    )
  }

  // Sans portefeuille, un visiteur ne voit RIEN d'un vote en cours : ni sa
  // phase, ni ses propositions. Seul le résultat d'un vote dépouillé (status
  // 5) lui est ouvert — le spec exige que "tout le monde consulte le
  // résultat", il n'exige pas d'exposer le déroulé. La lecture reste publique
  // (usePublicClient / useReadContract sans `account`), c'est bien l'affichage
  // qui est restreint, pas la chaîne.
  if (!isConnected) {
    return (
      <main>
        <NotConnected />
        {/*
          Vote dépouillé : le résultat est public, son intitulé aussi — un
          résultat sans son sujet serait illisible. Hors status 5, le sujet
          reste masqué comme le reste du déroulé.
        */}
        {status === 5 && (
          <div className="mx-auto mt-6 max-w-md">
            <h1 className="mb-4 text-lg font-semibold">{subjectLabel(subject)}</h1>
            <Winner votingAddress={votingAddress} proposals={proposalsQuery.proposals} />
          </div>
        )}
        {/*
          Vote en cours : on accuse réception de la page sans rien révéler du
          déroulé (ni phase exacte, ni propositions). Sans cet avis, un visiteur
          arrivé par lien direct ne verrait qu'une invitation à se connecter,
          sans savoir que le vote existe bel et bien.
        */}
        {!isLoading && status !== undefined && status !== 5 && (
          <div className="mx-auto mt-6 max-w-md">
            <Alert>
              <AlertDescription>
                Ce vote est en cours. Connectez votre portefeuille pour le consulter ; son
                résultat sera public une fois le dépouillement effectué.
              </AlertDescription>
            </Alert>
          </div>
        )}
      </main>
    )
  }

  return (
    <main className="mx-auto mt-16 max-w-md">
      {/*
        Intitulé du vote en tête de page pour un connecté (le seul cas où le
        déroulé du vote est affiché, cf. branche !isConnected ci-dessus qui
        reste inchangée). Fallback sobre si créé sans intitulé (champ
        facultatif, cf. useCreateVoting/Home.tsx).
      */}
      <h1 className="mb-4 text-lg font-semibold">{subjectLabel(subject)}</h1>
      <Card>
        <CardHeader>
          <CardTitle>Portefeuille connecté</CardTitle>
          <CardDescription>
            {isLoading ? "Lecture du rôle en cours..." : statusLabel}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{address ? shortAddress(address) : "..."}</Badge>
          {/* Badge de phase permanent : visible quel que soit le rôle, pas
              seulement dans le texte de CardDescription (cf. Étape 8). */}
          {statusLabel && <Badge variant="secondary">Phase : {statusLabel}</Badge>}
          {isOwner && <Badge>Propriétaire</Badge>}
          {isVoter && <Badge variant="secondary">Électeur{hasVoted ? " · a voté" : ""}</Badge>}
          {!isOwner && !isVoter && !isLoading && <Badge variant="outline">Visiteur</Badge>}
          {isVoter && hasVoted && votedProposalId !== undefined && (
            <span className="text-sm text-muted-foreground">
              Proposition votée : #{votedProposalId}
            </span>
          )}
        </CardContent>
      </Card>
      {/*
        Dashboard live : rendu à tout connecté (owner, électeur ou simple
        visiteur connecté), jamais en phase 0 (aucune proposition ni vote à
        montrer). Le composant lui-même masque ensuite au cas par cas les
        sections qui n'ont pas encore de sens (cf. VoteDashboard.tsx).
      */}
      {status !== undefined && status !== 0 && (
        <div className="mt-6">
          <VoteDashboard
            status={status}
            proposals={proposalsQuery.proposals}
            currentRoundTotalVotes={proposalsQuery.currentRoundTotalVotes}
            voters={votersQuery.voters}
            refetchProposals={proposalsQuery.refetch}
            refetchVoters={votersQuery.refetch}
          />
        </div>
      )}
      {/*
        Status 5 (VotesTallied) : le résultat prend le dessus, en tête de
        page, juste après la carte de rôle. Tous les panneaux d'écriture
        disparaissent (cf. AddVoter/AdminPanel/VoterPanel, chacun gaté sur
        `status`), la liste des propositions peut rester pour les électeurs.
      */}
      {status === 5 && (
        <div className="mt-6">
          <Winner votingAddress={votingAddress} proposals={proposalsQuery.proposals} />
        </div>
      )}
      {/*
        Owner absent + tour MAX_ROUNDS toujours à égalité : la décision est
        entre les mains de l'owner (resolveTie, cf. AdminPanel), les autres
        connectés n'ont rien à faire d'autre qu'attendre — avis sobre plutôt
        qu'un panneau vide.
      */}
      {status === 4 && awaitingOwnerTieBreak && !isOwner && (
        <div className="mt-6">
          <Alert>
            <AlertDescription>
              Le dernier tour de départage reste à égalité, en attente du choix du propriétaire.
            </AlertDescription>
          </Alert>
        </div>
      )}
      {/*
        ProposalList est affichée à tout connecté, pas seulement aux
        électeurs : la base de données d'events (useProposals) ne porte plus
        aucun modifier onlyVoters, elle est lisible par n'importe qui.
      */}
      <div className="mt-6">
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
        />
      </div>
      {/*
        Demande d'enregistrement : réservée à un connecté qui n'est ni owner
        ni déjà électeur, ceux-là ont déjà leur propre panneau (AdminPanel /
        VoterPanel). Le composant se ferme lui-même hors phase 0.
      */}
      {!isOwner && !isVoter && (
        <div className="mt-6">
          <RequestRegistration
            votingAddress={votingAddress}
            status={status}
            hasRequested={hasRequested}
            refetch={refetchAll}
          />
        </div>
      )}
      {isOwner && (
        <div className="mt-6 flex flex-col gap-6">
          <AddVoter votingAddress={votingAddress} status={status} refetch={refetchAll} />
          <RegistrationRequests
            votingAddress={votingAddress}
            status={status}
            requests={registrationRequestsQuery.requests}
            isError={registrationRequestsQuery.isError}
            registeredVoters={votersQuery.voters}
            refetch={refetchAll}
          />
          <AdminPanel
            votingAddress={votingAddress}
            status={status}
            awaitingOwnerTieBreak={awaitingOwnerTieBreak}
            tiedLeaderIds={proposalsQuery.tiedLeaderIds}
            proposals={proposalsQuery.proposals}
            refetch={refetchAll}
          />
        </div>
      )}
      {/*
        VoterList n'a plus de raison d'être cantonnée à l'owner : la liste
        d'adresses vient des events (aucun contrôle d'accès), et le détail
        par électeur (getVoter) est désormais lisible par n'importe quel
        électeur connecté, pas seulement l'owner (cf. useVoterDetails).
      */}
      <div className="mt-6">
        <VoterList
          votingAddress={votingAddress}
          currentRound={currentRound}
          voters={votersQuery.voters}
          isLoading={votersQuery.isLoading}
          isError={votersQuery.isError}
          refetch={refetchAll}
        />
      </div>
      {isVoter && (
        <div className="mt-6">
          <VoterPanel
            votingAddress={votingAddress}
            status={status}
            hasVoted={hasVoted}
            votedProposalId={votedProposalId}
            proposalsCount={proposalsCount}
            refetch={refetchAll}
          />
        </div>
      )}
    </main>
  )
}

export default Voting
