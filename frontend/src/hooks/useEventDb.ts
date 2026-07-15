'use client'

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react"
import { usePublicClient } from "wagmi"

// Le PublicClient renvoyé par usePublicClient peut être `undefined` (avant
// hydratation, config non résolue...) : ce type dérivé exprime le client
// GARANTI défini que reçoit `fetcher` ci-dessous, une fois le garde-fou passé.
// Exporté pour que chaque hook concret type son propre fetcher sans réimporter
// wagmi juste pour ça.
export type PublicClient = NonNullable<ReturnType<typeof usePublicClient>>

export type EventDbResult<T> = {
  data: T
  // true SEULEMENT tant qu'aucune lecture n'a encore abouti : "je ne sais rien
  // encore" et "je relis ce que je sais déjà" sont deux affirmations
  // distinctes. Une relecture (poll du tableau de bord toutes les 10 s,
  // refetch après écriture) ne doit PAS rendre l'écran ignorant : les
  // propositions ne changent pas sous nos yeux, les faire disparaître derrière
  // « Lecture des propositions... » à chaque tour d'horloge est un mensonge
  // clignotant. C'est le même piège que le bandeau avait payé avec sa phase.
  isLoading: boolean
  // true si le dernier appel du fetcher a échoué (RPC en défaut, etc). Une
  // lecture en échec n'est PAS une preuve d'absence : `data` garde son
  // dernier contenu valide, jamais écrasé, pour ne pas mentir en affichant un
  // vide là où on ne sait simplement pas (cf. docstrings des hooks concrets
  // useProposals/useVoters/useRegistrationRequests/useVotings).
  isError: boolean
  refetch: () => void
}

/**
 * Squelette commun aux hooks "base de données d'events" (useProposals,
 * useVoters, useRegistrationRequests, useVotings) : usePublicClient +
 * useState + un fetcher async enveloppé dans try/catch/finally + un
 * useEffect qui le déclenche + un refetch manuel. Chacun des quatre hooks ne
 * garde plus que sa logique de domaine (décodage de logs, partitionnement par
 * tour pour useProposals, tri par statut pour useVotings) et passe cette
 * logique ici sous forme de `fetcher`.
 *
 * `fetcher` reçoit un PublicClient garanti défini et renvoie la donnée
 * complète à stocker (jamais des setters partiels) : pour un hook comme
 * useProposals qui expose PLUSIEURS valeurs dérivées (proposals,
 * eligibleProposalIds, tiedLeaderIds, currentRoundTotalVotes), `T` est alors
 * un objet qui les bundle toutes, afin qu'elles soient remplacées ATOMIQUEMENT
 * en un seul setState — jamais mises à jour indépendamment, ce qui pourrait
 * laisser un rendu intermédiaire incohérent entre elles.
 *
 * `fetcher` doit être un useCallback côté appelant (cf. useProposals, dont le
 * fetcher dépend aussi de winningCountQuery.data/previousWinningCountQuery.data) :
 * le useEffect ci-dessous ne dépend que de l'identité de `fetcher`, exactement
 * comme le faisait déjà chaque hook d'origine avec son
 * `useEffect(fetchX, [fetchX])`. Un changement d'identité de `fetcher`
 * redéclenche donc le fetch.
 *
 * `onNoClient`, optionnel, reproduit le cas `!publicClient` de chaque hook
 * d'origine. Par défaut (non fourni), c'est un pur no-op : ni `isLoading` ni
 * `isError` ni `data` ne bougent, comme le faisait le `if (!publicClient)
 * return` de useVoters/useRegistrationRequests/useVotings. useProposals est
 * seul à s'en écarter (il remettait `proposals` à `[]` dans ce cas précis,
 * sans toucher aux autres champs bundlés) : il fournit alors un `onNoClient`
 * dédié qui ne touche que ce sous-champ via le setter reçu en argument.
 */
export const useEventDb = <T,>(
  initialData: T,
  fetcher: (publicClient: PublicClient) => Promise<T>,
  onNoClient?: (setData: Dispatch<SetStateAction<T>>) => void
): EventDbResult<T> => {
  const publicClient = usePublicClient()
  const [data, setData] = useState<T>(initialData)
  const [isFetching, setIsFetching] = useState(false)
  // Basculé une fois pour toutes à la PREMIÈRE lecture réussie : au-delà,
  // `data` porte une vérité connue, qu'une relecture ne doit jamais effacer de
  // l'écran le temps de son aller-retour.
  const [hasLoaded, setHasLoaded] = useState(false)
  const [isError, setIsError] = useState(false)

  const fetchData = useCallback(async () => {
    if (!publicClient) {
      onNoClient?.(setData)
      return
    }

    setIsFetching(true)
    try {
      const result = await fetcher(publicClient)
      setData(result)
      setHasLoaded(true)
      setIsError(false)
    } catch {
      // On ne touche pas à `data` : un échec de lecture n'est pas une preuve
      // d'absence, écraser la dernière valeur connue serait mentir à
      // l'utilisateur (cf. docstring ci-dessus). Seul isError signale l'échec.
      setIsError(true)
    } finally {
      setIsFetching(false)
    }
    // onNoClient est volontairement absent des deps : c'est un callback
    // d'initialisation stable côté appelant (défini une fois, cf. useProposals),
    // pas une donnée dont le changement doit redéclencher un fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicClient, fetcher])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  return { data, isLoading: isFetching && !hasLoaded, isError, refetch: fetchData }
}
