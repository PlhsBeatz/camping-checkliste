'use client'

/**
 * Mitreisende des gewählten Urlaubs (#245): Cache zuerst (Memory/IndexedDB), dann Netzwerk.
 * Der Setter bleibt nach außen verfügbar (Hydration aus dem Speicher beim Mount).
 */
import { useEffect, useState } from 'react'
import type { Mitreisender } from '@/lib/db/types'
import { fetchAndCache, getCachedVacationMitreisende } from '@/lib/offline-sync'
import { cacheVacationMitreisende } from '@/lib/offline-db'
import {
  loadLocalVacationMitreisende,
  setVacationMitreisendeMemory,
} from '@/lib/vacation-mitreisende-memory'

export function useVacationMitreisende(selectedVacationId: string | null) {
  const [vacationMitreisende, setVacationMitreisende] = useState<Mitreisender[]>([])

  // Mitreisende / Packprofile: Cache zuerst (sofort), dann Netzwerk (aktuell halten).
  // Ohne Cache-first wartet die UI auf den API-Call – selectedPackProfile steht dann
  // schon aus dem Storage, aber Namen/Avatare fehlen („??", leere Profil-Auswahl).
  useEffect(() => {
    if (!selectedVacationId) {
      setVacationMitreisende([])
      return
    }
    const vacationId = selectedVacationId
    let cancelled = false

    void (async () => {
      const local = await loadLocalVacationMitreisende(vacationId)
      if (!cancelled && local) {
        setVacationMitreisende(local)
      }

      const { data } = await fetchAndCache<Mitreisender[]>(
        `/api/mitreisende?vacationId=${vacationId}`,
        (items) => cacheVacationMitreisende(vacationId, items),
        () => getCachedVacationMitreisende(vacationId),
        { cache: 'no-store' }
      )
      if (!cancelled && data !== null) {
        setVacationMitreisende(data)
        if (data.length > 0) {
          setVacationMitreisendeMemory(vacationId, data)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [selectedVacationId])

  useEffect(() => {
    if (!selectedVacationId || vacationMitreisende.length === 0) return
    setVacationMitreisendeMemory(selectedVacationId, vacationMitreisende)
  }, [selectedVacationId, vacationMitreisende])

  return [vacationMitreisende, setVacationMitreisende] as const
}
