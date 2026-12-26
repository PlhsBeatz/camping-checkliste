'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Vacation, VacationCampingStay } from '@/lib/db/types'
import { offlineQueryFn } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { fetchAndCache, getCachedHomeLocation } from '@/lib/offline-sync'
import { cacheHomeLocation, cacheReiseStays, getCachedReiseStays } from '@/lib/offline-db'
import { findRelevantVacation, getTripPhase } from '@/lib/trip-readiness'
import { useVacationsQuery } from '@/hooks/use-stammdaten-queries'

type HomeLocation = {
  heimat_adresse?: string | null
  heimat_lat: number | null
  heimat_lng: number | null
}

const NO_STAYS: VacationCampingStay[] = []
/** Ohne Netz und ohne Offline-Kopie: so oft erneut versuchen */
const NEUER_VERSUCH_MS = 30_000
/** Danach nur noch bei „online“ – bei dauerhaften Fehlern den Worker nicht weiter belasten */
const MAX_VERSUCHE = 20

/**
 * Urlaub, Aufenthalte und Heimatort für die Rast-Erkennung (#215).
 *
 * Ab drei Tagen vor der Abfahrt liegen die Daten offline bereit, damit ein Start im Funkloch genügt.
 * Fehlt etwas, wird es nachgeladen – auch wenn der Browser kein „online“ meldet.
 *
 * @param heute aktueller Kalendertag; ändert er sich (App über Nacht offen), wird neu bewertet
 */
export function useReiseDaten(userId: string | null, heute: string) {
  const queryClient = useQueryClient()
  const an = userId != null
  const vacationsQuery = useVacationsQuery({ enabled: an })
  const vacations = vacationsQuery.data

  const homeQuery = useQuery({
    queryKey: queryKeys.profile.homeLocation(userId),
    enabled: an,
    queryFn: offlineQueryFn<HomeLocation>({
      url: '/api/profile/home-location',
      cacheWrite: (d) =>
        cacheHomeLocation({
          heimat_adresse: d.heimat_adresse ?? null,
          heimat_lat: d.heimat_lat,
          heimat_lng: d.heimat_lng,
        }),
      cacheRead: getCachedHomeLocation,
    }),
  })
  const heimatLat = homeQuery.data?.heimat_lat ?? null
  const heimatLng = homeQuery.data?.heimat_lng ?? null
  const homeCoords = useMemo(
    () => (heimatLat != null && heimatLng != null ? { lat: heimatLat, lng: heimatLng } : null),
    [heimatLat, heimatLng]
  )

  const reiseUrlaub = useMemo<Vacation | null>(() => {
    // `heute` steckt nur in der Abhängigkeit: Beide Funktionen lesen das Datum selbst
    void heute
    if (!an) return null
    const urlaub = findRelevantVacation(vacations)
    if (!urlaub) return null
    const phase = getTripPhase(urlaub)
    return phase === 'departure_approaching' || phase === 'departure_day' || phase === 'on_trip'
      ? urlaub
      : null
  }, [an, vacations, heute])
  const urlaubId = reiseUrlaub?.id ?? null

  const staysQuery = useQuery({
    queryKey: queryKeys.vacations.reiseStays(urlaubId ?? ''),
    enabled: urlaubId != null,
    queryFn: async (): Promise<VacationCampingStay[]> => {
      const id = urlaubId!
      const { data } = await fetchAndCache<{ stays?: VacationCampingStay[] }>(
        `/api/vacations/${id}`,
        (d) => cacheReiseStays(id, d.stays ?? []),
        async () => {
          const stays = await getCachedReiseStays(id)
          return stays ? { stays } : null
        }
      )
      if (!data) throw new Error('Aufenthalte nicht geladen')
      return data.stays ?? []
    },
  })

  // Urlaub geändert oder neu geladen, neuer Tag: Aufenthalte auffrischen (z. B. Etappe verschoben)
  const stand = `${vacationsQuery.dataUpdatedAt}|${heute}`
  const letzterStand = useRef(stand)
  useEffect(() => {
    if (letzterStand.current === stand) return
    letzterStand.current = stand
    if (urlaubId) void queryClient.invalidateQueries({ queryKey: queryKeys.vacations.reiseStays(urlaubId) })
  }, [stand, urlaubId, queryClient])

  const fehlt = an && (vacationsQuery.isError || homeQuery.isError || staysQuery.isError)
  const nachladen = useRef(() => {})
  nachladen.current = () => {
    if (document.visibilityState !== 'visible') return
    for (const q of [vacationsQuery, homeQuery, staysQuery]) {
      if (q.isError && !q.isFetching) void q.refetch()
    }
  }
  useEffect(() => {
    if (!fehlt) return
    const lauf = () => nachladen.current()
    let versuche = 0
    const timer = window.setInterval(() => {
      if (++versuche > MAX_VERSUCHE) window.clearInterval(timer)
      else lauf()
    }, NEUER_VERSUCH_MS)
    window.addEventListener('online', lauf)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', lauf)
    }
  }, [fehlt])

  return {
    vacations: an ? vacations : NO_VACATIONS,
    stays: urlaubId ? (staysQuery.data ?? NO_STAYS) : NO_STAYS,
    homeCoords: an ? homeCoords : null,
  }
}

const NO_VACATIONS: Vacation[] = []
