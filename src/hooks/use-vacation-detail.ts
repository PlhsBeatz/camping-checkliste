'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useQuery } from '@tanstack/react-query'
import type { ApiResponse } from '@/lib/api-types'
import type {
  Campingplatz,
  Mitreisender,
  Vacation,
  VacationCampingStay,
} from '@/lib/db/types'
import type { UrlaubCampingplatzEmail } from '@/lib/booking-types'
import { getCachedVacationMitreisende, getCachedVacations } from '@/lib/offline-sync'
import { queryKeys } from '@/lib/query-keys'

export type VacationDetail = {
  vacation: Vacation | null
  mitreisende: Mitreisender[]
  campingplaetze: Campingplatz[]
  stays: VacationCampingStay[]
  stayEmails: Record<string, UrlaubCampingplatzEmail[]>
  error: string | null
}

export const EMPTY_VACATION_DETAIL: VacationDetail = {
  vacation: null,
  mitreisende: [],
  campingplaetze: [],
  stays: [],
  stayEmails: {},
  error: null,
}

/** Urlaub mit Mitreisenden und Aufenthalten laden; offline Grunddaten aus IndexedDB. */
async function loadVacationDetail(id: string): Promise<VacationDetail> {
  const fromCache = async (): Promise<VacationDetail | null> => {
    if (typeof navigator === 'undefined' || navigator.onLine) return null
    const v = (await getCachedVacations()).find((c) => c.id === id)
    if (!v) return null
    return {
      ...EMPTY_VACATION_DETAIL,
      vacation: v,
      mitreisende: await getCachedVacationMitreisende(id),
    }
  }
  try {
    const res = await fetch(`/api/vacations/${id}`)
    const data = (await res.json()) as ApiResponse<{
      vacation: Vacation
      mitreisende: Mitreisender[]
      campingplaetze: Campingplatz[]
      stays?: VacationCampingStay[]
      stayEmails?: Record<string, UrlaubCampingplatzEmail[]>
    }>
    if (!data.success || !data.data) {
      return (await fromCache()) ?? { ...EMPTY_VACATION_DETAIL, error: apiFehlertext(data) ?? 'Nicht gefunden' }
    }
    return {
      vacation: data.data.vacation,
      mitreisende: data.data.mitreisende,
      campingplaetze: data.data.campingplaetze,
      stays: data.data.stays ?? [],
      stayEmails: data.data.stayEmails ?? {},
      error: null,
    }
  } catch {
    return (await fromCache()) ?? { ...EMPTY_VACATION_DETAIL, error: 'Laden fehlgeschlagen' }
  }
}

/** Detaildaten eines Urlaubs (Urlaub, Mitreisende, Aufenthalte, verknüpfte E-Mails). */
export function useVacationDetail(id: string) {
  return useQuery({
    queryKey: queryKeys.vacations.detail(id),
    enabled: !!id,
    queryFn: () => loadVacationDetail(id),
  })
}
