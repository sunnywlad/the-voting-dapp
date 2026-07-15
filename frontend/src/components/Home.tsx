'use client'

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { useAccount, usePublicClient } from "wagmi"
import { Input } from "@/components/ui/input"
import { Alert, AlertDescription } from "@/components/ui/alert"
import RetryAlert from "@/components/RetryAlert"
import MyVotings from "@/components/MyVotings"
import VotingRow from "@/components/VotingRow"
import SectionLabel from "@/components/SectionLabel"
import { Chevron } from "@/components/VoterList"
import PlasmaGlobe from "@/components/PlasmaGlobe"
import type { Address } from "viem"
import type { Proposal } from "@/hooks/useProposals"
import type { VotingSummary } from "@/hooks/useVotings"
import { useVotings } from "@/hooks/useVotings"
import { useMyVotings } from "@/hooks/useMyVotings"
import { useCreateVoting } from "@/hooks/useCreateVoting"
import { factoryDeploymentBlock } from "@/constants"
import { PALETTE } from "@/lib/palette"

// Format français exact de la date/heure d'un bloc (remplace l'ancienne
// approximation en heures, qui reposait sur ~12s/bloc) : jour, mois en
// lettres, année, heure locale du navigateur.
const blockDateFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

// Adresse nulle typée : le globe décoratif n'interroge aucun contrat réel
// (status 3 ≠ 5 ⇒ la lecture winningProposalID reste désactivée), mais la prop
// votingAddress attend un Address.
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address

// 50 propositions SYNTHÉTIQUES pour le globe de fond, calculées UNE FOIS au
// chargement du module, de façon DÉTERMINISTE (pseudo-bruit sinus figé sur
// l'index) : jamais Math.random() en rendu, qui casserait l'hydratation
// (serveur ≠ client). Les compteurs de voix balayent une large plage pour que
// les rayons des nœuds respirent. Le globe étant inerte, description/proposer
// ne sont jamais lus.
const DECORATIVE_PROPOSALS: Proposal[] = Array.from({ length: 50 }, (_, i) => ({
  id: i,
  description: "",
  proposer: ZERO_ADDRESS,
  currentRoundVoteCount: Math.floor(Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 60),
  blockNumber: BigInt(0),
}))

// Les cinq vues de la colonne d'accueil. `create`/`ongoing`/`mine` n'ont de
// sens qu'un portefeuille connecté ; `finished`/`search` sont ouvertes à tous.
type HomeView = "create" | "ongoing" | "finished" | "mine" | "search"

type EntryProps = {
  id: HomeView
  label: string
  selected: boolean
  onClick: (id: HomeView) => void
}

// Même grammaire que SectionMenu : l'entrée active se signale UNIQUEMENT par un
// filet cyan posé sous elle, jamais par un libellé qui changerait d'encre
// (l'apparence d'un intitulé est la même partout sur le site). Le filet est
// toujours là, transparent au repos, pour que rien ne bouge au changement de
// vue. PAS de compte Kanit ici : la liste des votes est paginée et incomplète,
// un compte affiché mentirait sur le total réel.
const Entry = ({ id, label, selected, onClick }: EntryProps) => (
  <button
    type="button"
    onClick={() => onClick(id)}
    aria-current={selected ? "page" : undefined}
    className="flex cursor-pointer items-baseline gap-2 border-b-2 pb-1"
    style={{ borderColor: selected ? PALETTE.cyan : "transparent" }}
  >
    <SectionLabel>{label}</SectionLabel>
  </button>
)

/**
 * Page d'accueil : un bandeau d'entrées (même grammaire que SectionMenu) au-
 * dessus d'une colonne unique qui bascule d'une vue à l'autre. La liste
 * générale est paginée (useVotings) : seuls les DEFAULT_WINDOW_BLOCKS derniers
 * blocs sont chargés au premier rendu, « charger les votes plus anciens » recule
 * d'une tranche, et la recherche par date (via /api/block-by-date, Etherscan
 * côté serveur) saute directement à une période plus ancienne via loadRange.
 *
 * Tout connecté peut créer un vote (createVoting est permissionless côté
 * contrat) ; le clone créé devient sien (owner = msg.sender), on y redirige
 * aussitôt le reçu confirmé.
 */
const Home = () => {
  const { isConnected, address } = useAccount()
  const router = useRouter()
  const votingsResult = useVotings()
  const {
    votings,
    isLoading,
    isError,
    refetch,
    loadMore,
    loadRange,
    hasMore,
    oldestBlockLoaded,
    newestBlockLoaded,
  } = votingsResult
  const myVotingsResult = useMyVotings(address)

  // Timestamp exact du bloc le plus ancien chargé, pour l'affichage « Votes
  // depuis le ... » : un seul appel RPC par changement de oldestBlockLoaded,
  // garde d'annulation identique à celle de useVotings/VoteRoute (cancelled
  // dans le cleanup du useEffect) pour ignorer une réponse tardive si
  // oldestBlockLoaded change entre-temps (loadMore/loadRange successifs).
  const publicClient = usePublicClient()
  const [oldestBlockTimestamp, setOldestBlockTimestamp] = useState<bigint | undefined>(undefined)
  useEffect(() => {
    if (!publicClient || oldestBlockLoaded === undefined) {
      setOldestBlockTimestamp(undefined)
      return
    }
    let cancelled = false

    publicClient
      .getBlock({ blockNumber: oldestBlockLoaded })
      .then((block) => {
        if (!cancelled) setOldestBlockTimestamp(block.timestamp)
      })
      .catch(() => {
        if (!cancelled) setOldestBlockTimestamp(undefined)
      })

    return () => {
      cancelled = true
    }
  }, [publicClient, oldestBlockLoaded])

  const [subject, setSubject] = useState("")
  const { createVoting, isPending } = useCreateVoting((votingAddress) => {
    setSubject("")
    refetch()
    router.push(`/vote/${votingAddress}`)
  })

  // Vue par défaut : « Votes terminés » (la seule visible sans portefeuille).
  // isConnected est faux au tout premier rendu (hydratation) puis passe à vrai
  // une fois wagmi restauré, d'où un useEffect sur la TRANSITION plutôt qu'une
  // valeur initiale de useState. wasConnected en ref, pas en state, pour ne pas
  // déclencher un rendu de plus rien que pour ce suivi.
  // - déconnecté → connecté : on bascule sur « Mes votes ».
  // - connecté → déconnecté sur une vue réservée aux connectés (create/mine) :
  //   on retombe sur « Votes terminés », pour ne jamais laisser l'utilisateur
  //   échoué sur une vue devenue masquée. « Votes en cours » reste accessible
  //   déconnecté, donc n'est plus réinitialisée.
  const [view, setView] = useState<HomeView>("finished")
  const wasConnected = useRef(false)
  useEffect(() => {
    if (isConnected && !wasConnected.current) {
      setView("mine")
    } else if (!isConnected && wasConnected.current) {
      setView((v) => (v === "create" || v === "mine" ? "finished" : v))
    }
    wasConnected.current = isConnected
  }, [isConnected])

  // Vue par défaut retenue au clic sur l'entrée déjà active (même règle que
  // SectionMenu : cliquer l'active ramène à l'action principale).
  const defaultView: HomeView = isConnected ? "mine" : "finished"
  const selectView = (id: HomeView) => setView(id === view ? defaultView : id)

  // Critère propriétaire : texte tapé (ownerText) vs critère réellement lancé
  // (ownerQuery), même discipline que VoterSearch, pour que la liste ne bouge
  // qu'au clic sur le triangle.
  const [ownerText, setOwnerText] = useState("")
  const [ownerQuery, setOwnerQuery] = useState<string | undefined>(undefined)
  // Case « terminé » : effet immédiat, affichée pour tous (connecté comme
  // déconnecté, l'affichage des listes est désormais aligné).
  const [doneOnly, setDoneOnly] = useState(false)

  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [dateSearchError, setDateSearchError] = useState<string | undefined>(undefined)
  const [dateSearchLoading, setDateSearchLoading] = useState(false)
  // Une recherche par date a-t-elle été lancée ? (le mot-clé/propriétaire/« terminé »
  // se lisent de leur propre état ; la date, elle, ne laisse pas de trace dans
  // un filtre — elle recharge la fenêtre — d'où ce drapeau.) Sert à n'afficher la
  // liste de résultats (et son éventuel « aucun vote ») QU'APRÈS une recherche.
  const [dateSearched, setDateSearched] = useState(false)

  const searchByOwner = () => {
    const trimmed = ownerText.trim()
    if (!trimmed) return
    setOwnerQuery(trimmed)
  }

  const searchByDate = async () => {
    setDateSearchError(undefined)
    if (!dateFrom || !dateTo) {
      setDateSearchError("Choisissez les deux dates.")
      return
    }
    // Bornes du jour entier : début à 00:00, fin à 23:59:59, sans quoi une
    // recherche « le 12 » raterait les votes créés en fin de journée du 12.
    const fromTimestamp = Math.floor(new Date(`${dateFrom}T00:00:00Z`).getTime() / 1000)
    const toTimestamp = Math.floor(new Date(`${dateTo}T23:59:59Z`).getTime() / 1000)
    if (!Number.isFinite(fromTimestamp) || !Number.isFinite(toTimestamp)) {
      setDateSearchError("Dates invalides.")
      return
    }
    if (fromTimestamp > toTimestamp) {
      setDateSearchError("La date de début doit précéder la date de fin.")
      return
    }

    setDateSearchLoading(true)
    try {
      const res = await fetch(`/api/block-by-date?from=${fromTimestamp}&to=${toTimestamp}`)
      const body = await res.json()
      if (!res.ok) {
        setDateSearchError(body.error ?? "Erreur lors de la recherche par date.")
        return
      }
      const toBlock = BigInt(body.toBlock)
      // Aucun vote n'existait avant la factory : on ramène toute borne basse
      // en-deçà à factoryDeploymentBlock plutôt que d'interroger le néant.
      const fromBlock =
        BigInt(body.fromBlock) < factoryDeploymentBlock
          ? factoryDeploymentBlock
          : BigInt(body.fromBlock)
      if (fromBlock > toBlock) {
        setDateSearchError("Aucun vote n'a pu être créé avant le déploiement de la plateforme.")
        return
      }
      loadRange(fromBlock, toBlock)
      setDateSearched(true)
    } catch {
      setDateSearchError("Erreur lors de la recherche par date.")
    } finally {
      setDateSearchLoading(false)
    }
  }

  // UN SEUL déclencheur pour toute la recherche : le mot-clé et « terminé » sont
  // immédiats, mais le propriétaire et la période attendent ce lancement commun.
  const launchSearch = () => {
    if (ownerText.trim()) searchByOwner()
    if (dateFrom && dateTo) searchByDate()
  }

  // Affichage ALIGNÉ connecté/déconnecté : tous voient l'existence des votes
  // (intitulés publics via l'event). Le déroulé d'un vote en cours reste masqué
  // sur la page vote elle-même (avis « connectez-vous »), jamais dans ces listes.
  const ongoingVotings = votings.filter((v) => v.status !== 5)
  const finishedVotings = votings.filter((v) => v.status === 5)

  // Recherche : composition en ET. Le propriétaire ne filtre qu'une fois lancé
  // (ownerQuery) ; « terminé » restreint au statut 5. La date, elle, ne filtre
  // pas ici : elle recharge une fenêtre de blocs via loadRange, donc agit sur
  // `votings` en amont. Adresses en minuscules des deux côtés (viem ne
  // checksumme pas les adresses brutes).
  const searchResults = votings.filter((v) => {
    const matchesOwner = ownerQuery
      ? v.owner.toLowerCase().includes(ownerQuery.toLowerCase())
      : true
    const matchesDone = doneOnly ? v.status === 5 : true
    return matchesOwner && matchesDone
  })

  // Aucune recherche lancée ⇒ on n'affiche RIEN à la place des résultats. Le
  // « terminé » compte dès qu'il est coché, le propriétaire une fois lancé, la
  // date via son drapeau.
  const hasSearched = ownerQuery !== undefined || doneOnly || dateSearched

  // Date/heure exacte du DÉBUT de la fenêtre chargée : sert à l'état vide.
  const coveredSince =
    oldestBlockTimestamp !== undefined
      ? blockDateFormatter.format(new Date(Number(oldestBlockTimestamp) * 1000))
      : undefined

  // État vide d'une liste paginée : la phrase (Kanit noir), puis les numéros de
  // blocs de la fenêtre chargée juste dessous (Kanit noir aussi). Les liens
  // (charger / rechercher) vivent HORS de ce bloc, plus bas dans la vue.
  const emptyInfo = (kind: "terminé" | "en cours"): ReactNode => (
    <div className="flex flex-col gap-1">
      <span className="value-kanit text-foreground">
        {coveredSince
          ? `Aucun vote créé depuis le ${coveredSince} n'est ${kind}.`
          : `Aucun vote créé n'est ${kind} pour l'instant.`}
      </span>
      {oldestBlockLoaded !== undefined && newestBlockLoaded !== undefined && (
        <span className="value-kanit text-sm text-foreground">
          blocs {oldestBlockLoaded.toString()} → {newestBlockLoaded.toString()}
        </span>
      )}
    </div>
  )

  // « Charger les votes plus anciens » : un LIEN (idiome d'action, Libre
  // Baskerville noir + triangle bleu), affiché pour TOUS. Sinon, une fois tout
  // l'historique atteint, une simple mention.
  const loadMoreLink = !isLoading ? (
    hasMore ? (
      <button
        type="button"
        onClick={loadMore}
        className="flex w-fit cursor-pointer items-center gap-2 text-foreground"
      >
        <span>Charger les votes plus anciens</span>
        <Chevron open={false} direction="right" />
      </button>
    ) : (
      <span className="value-kanit text-sm text-foreground">
        Historique complet chargé, jusqu&apos;au déploiement de la plateforme.
      </span>
    )
  ) : null

  // « Recherchez des votes plus anciens » : lien vers la recherche, posé TOUT EN
  // BAS de la vue quand la liste est vide.
  const searchOlderLink = (
    <button
      type="button"
      onClick={() => setView("search")}
      className="flex w-fit cursor-pointer items-center gap-2 text-foreground"
    >
      <span>Recherchez des votes plus anciens</span>
      <Chevron open={false} direction="right" />
    </button>
  )

  // Rend une liste de votes (états chargement/erreur/vide inclus). Chaque ligne
  // reçoit propriétaire et phase, deux valeurs Kanit (cf. VotingRow).
  const renderVotingList = (list: VotingSummary[], emptyContent: ReactNode) => (
    <>
      {isLoading && <p className="text-sm text-muted-foreground">Lecture des votes…</p>}
      {!isLoading && isError && (
        <RetryAlert
          message="Impossible de lire les votes créés sur la plateforme."
          onRetry={refetch}
        />
      )}
      {!isLoading && !isError && list.length === 0 && (
        <div className="text-sm text-muted-foreground">{emptyContent}</div>
      )}
      {/* La liste reste affichée MÊME en erreur : le hook conserve la dernière
          lecture réussie, la masquer reproduirait l'écran vide que l'alerte
          dénonce. */}
      {!isLoading &&
        list.map((v) => (
          <VotingRow
            key={v.address}
            address={v.address}
            subject={v.subject}
            status={v.status}
            owner={v.owner}
            account={address}
            createdAtBlock={v.createdAtBlock}
          />
        ))}
    </>
  )

  return (
    <>
      {/* Fond de page plein cadre : le globe plasma en mode décoratif, inerte et
          nourri de 50 propositions synthétiques. `pointer-events-none` est
          IMPÉRATIF — le globe ne doit jamais intercepter un clic destiné à l'UI
          au-dessus. `-z-10` le pose derrière le <main> (flux normal, z auto),
          l'opacité est un réglage unique volontairement ajustable. */}
      <div className="pointer-events-none fixed inset-0 -z-10 opacity-[.15]">
        <PlasmaGlobe
          decorative
          proposals={DECORATIVE_PROPOSALS}
          status={3}
          currentRound={1}
          awaitingOwnerTieBreak={false}
          eligibleProposalIds={undefined}
          tiedLeaderIds={new Set<number>()}
          owner={undefined}
          account={undefined}
          votingAddress={ZERO_ADDRESS}
          isError={false}
          refetch={() => {}}
          onFocusProposal={() => {}}
        />
      </div>

      <main className="mx-auto mt-16 flex max-w-5xl flex-col gap-6">
        {/* Hero en deux colonnes, le globe passant entre elles : à gauche la
            cascade de verbes (Ethereal), à droite le nom de marque en italique
            (comme le wordmark du footer) et l'accroche dessous, non italique et
            plus grosse. Texte latin de base uniquement (Ethereal n'a ni accents
            ni chiffres). */}
        <div className="flex items-stretch justify-between gap-12">
          <div className="font-ethereal leading-tight">
            <div className="pl-0 text-5xl">Participate</div>
            <div className="pl-8 text-5xl">Create</div>
            <div className="pl-16 text-5xl">Manage</div>
          </div>
          {/* Colonne droite étirée à la hauteur de la cascade : justify-between
              pose « The Voting dApp » au niveau de Participate (haut) et
              « Trustless public votes » au niveau de Manage (bas). */}
          <div className="flex flex-col justify-between text-right">
            <div className="font-ethereal text-6xl italic whitespace-nowrap">The Voting dApp</div>
            <div className="font-ethereal text-4xl text-foreground">Trustless public votes</div>
          </div>
        </div>

        {/* Bandeau : entrée d'action « Créer » en tête (la plus à gauche) quand
            connecté, puis les vues de liste, la recherche en dernier. Même
            grammaire que SectionMenu. */}
        <nav className="flex flex-wrap items-baseline gap-x-8 gap-y-2 font-serif">
          {isConnected && (
            <Entry id="create" label="Créer" selected={view === "create"} onClick={selectView} />
          )}
          {isConnected && (
            <Entry
              id="ongoing"
              label="Votes en cours"
              selected={view === "ongoing"}
              onClick={selectView}
            />
          )}
          <Entry
            id="finished"
            label="Votes terminés"
            selected={view === "finished"}
            onClick={selectView}
          />
          {/* « Votes en cours » côté déconnecté : posé ICI (entre Terminés et
              Rechercher) plutôt qu'en 2ᵉ place comme chez le connecté, faute de
              « Créer »/« Mes votes » pour l'encadrer. Le déconnecté n'y voit que
              l'existence publique des votes (intitulés) ; le déroulé reste
              masqué, un clic mène à la page vote restreinte. */}
          {!isConnected && (
            <Entry
              id="ongoing"
              label="Votes en cours"
              selected={view === "ongoing"}
              onClick={selectView}
            />
          )}
          {isConnected && (
            <Entry id="mine" label="Mes votes" selected={view === "mine"} onClick={selectView} />
          )}
          <Entry id="search" label="Rechercher" selected={view === "search"} onClick={selectView} />
        </nav>

        <div className="flex flex-col gap-3">
          {/* Créer un vote : l'idiome d'action (pas de bouton plein). Le champ,
              puis un déclencheur = texte « Créer » (police du corps) suivi d'un
              triangle couché, le triangle APRÈS le texte comme toute action de
              saisie (Déposer/Voter). Intitulé vide accepté. */}
          {view === "create" && isConnected && (
            <div className="flex flex-col gap-6">
              {/* 140 octets max côté contrat (SubjectTooLong) : maxLength est un
                  confort d'UI, le contrat reste seul juge final des octets. */}
              <Input
                placeholder="Intitulé du vote (facultatif)"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={140}
                disabled={isPending}
                style={{ borderColor: PALETTE.cyan }}
              />
              <button
                type="button"
                onClick={() => createVoting(subject)}
                disabled={isPending}
                className="flex w-fit cursor-pointer items-center gap-2 disabled:cursor-default disabled:opacity-50"
              >
                <span>Créer un vote</span>
                <Chevron open={false} direction="right" />
              </button>
            </div>
          )}

          {view === "ongoing" && (
            <>
              {renderVotingList(ongoingVotings, emptyInfo("en cours"))}
              {loadMoreLink}
              {!isLoading && ongoingVotings.length === 0 && searchOlderLink}
            </>
          )}

          {view === "finished" && (
            <>
              {renderVotingList(finishedVotings, emptyInfo("terminé"))}
              {loadMoreLink}
              {!isLoading && finishedVotings.length === 0 && searchOlderLink}
            </>
          )}

          {view === "mine" && isConnected && (
            <MyVotings
              myVotings={myVotingsResult.myVotings}
              isLoading={myVotingsResult.isLoading}
              isError={myVotingsResult.isError}
              refetch={myVotingsResult.refetch}
              account={address}
            />
          )}

          {/* Rechercher : deux critères — propriétaire et période — lancés
              ensemble par un SEUL triangle ; « terminé » à part, immédiat.
              Grille à deux colonnes (libellé / champ), le fantôme du titre
              mesurant les deux pour caler la colonne des libellés. */}
          {view === "search" && (
            <div className="flex flex-col gap-3">
              <SectionLabel>Rechercher un vote</SectionLabel>
              <div className="grid w-fit grid-cols-[auto_1fr] items-center gap-2">
                <span aria-hidden className="label-caps invisible h-0 overflow-hidden col-span-2">
                  Rechercher un vote
                </span>

                {/* propriétaire : lancé par le triangle commun ci-dessous. */}
                <span className="shrink-0 text-sm text-foreground">propriétaire</span>
                <Input
                  type="text"
                  placeholder="0x…"
                  value={ownerText}
                  onChange={(e) => setOwnerText(e.target.value)}
                  style={{ borderColor: PALETTE.cyan }}
                  className="min-w-0 w-full"
                />

                {/* période : lancée par le même triangle. Contrairement à
                    VoterSearch (pur en mémoire), elle CHARGE une fenêtre de blocs
                    via loadRange (les votes plus anciens ne sont pas en mémoire). */}
                <span className="shrink-0 text-sm text-foreground">période</span>
                <div className="flex min-w-0 w-full items-center gap-2">
                  <Input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    disabled={dateSearchLoading}
                    style={{ borderColor: PALETTE.cyan }}
                    className={`min-w-0 w-full ${dateFrom ? "" : "text-muted-foreground"}`}
                  />
                  <Input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    disabled={dateSearchLoading}
                    style={{ borderColor: PALETTE.cyan }}
                    className={`min-w-0 w-full ${dateTo ? "" : "text-muted-foreground"}`}
                  />
                </div>
              </div>

              {/* UN SEUL triangle pour toute la recherche (propriétaire + période) :
                  « terminé » reste immédiat, ce triangle lance les deux critères
                  différés (propriétaire + période) d'un coup. */}
              <button
                type="button"
                onClick={launchSearch}
                disabled={!ownerText.trim() && !(dateFrom && dateTo)}
                aria-label="Lancer la recherche"
                className="w-fit cursor-pointer p-1 disabled:cursor-default disabled:opacity-40"
              >
                <Chevron open={false} direction="right" />
              </button>

              {/* « terminé » : effet immédiat, cyan, affichée pour TOUS (l'affichage
                  recherche est aligné connecté/déconnecté). */}
              <div className="flex items-center gap-2">
                <span
                  className="inline-flex items-center rounded-sm"
                  style={{ border: `1px solid ${PALETTE.cyan}` }}
                >
                  <input
                    type="checkbox"
                    id="done-only"
                    checked={doneOnly}
                    onChange={(e) => setDoneOnly(e.target.checked)}
                    style={{ accentColor: PALETTE.cyan }}
                  />
                </span>
                <label htmlFor="done-only" className="cursor-pointer text-sm text-foreground">
                  terminé
                </label>
              </div>

              {dateSearchError && (
                <Alert variant="destructive">
                  <AlertDescription>{dateSearchError}</AlertDescription>
                </Alert>
              )}

              {/* Rien tant qu'aucune recherche n'a été lancée ; une fois lancée,
                  la liste (ou « Aucun vote ne correspond. » en Kanit noir). */}
              {hasSearched &&
                renderVotingList(
                  searchResults,
                  <span className="value-kanit text-foreground">Aucun vote ne correspond.</span>
                )}
            </div>
          )}
        </div>
      </main>
    </>
  )
}

export default Home
