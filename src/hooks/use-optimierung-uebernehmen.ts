'use client'

import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Optimierung, Vacation } from '@/lib/db/types'
import { cacheOptimierung } from '@/lib/offline-db'
import { getCachedOptimierungen } from '@/lib/offline-sync'
import {
  optimierungEinsetzen,
  optimierungMitAenderung,
  type OptimierungFelder,
} from '@/lib/optimierung-lokal'
import { queryKeys } from '@/lib/query-keys'

/**
 * Übernimmt eine Änderung aus der Warteschlange sofort in Liste, Detailseite und Offline-Cache.
 * Nach dem Abgleich lädt `QueryProvider` den Stand des Servers.
 */
export function useOptimierungUebernehmen(vacations: Vacation[]) {
  const queryClient = useQueryClient()
  return useCallback(
    async (vorher: Optimierung | null, id: string, felder: OptimierungFelder): Promise<void> => {
      const { list, detail } = queryKeys.optimierungen
      const cached = await getCachedOptimierungen().catch(() => [] as Optimierung[])
      const liste = queryClient.getQueryData<Optimierung[]>(list) ?? cached
      const eintrag = optimierungMitAenderung(liste, vorher, id, felder, vacations)
      queryClient.setQueryData<Optimierung[]>(list, optimierungEinsetzen(liste, eintrag))
      queryClient.setQueryData<Optimierung | null>(detail(id), eintrag)
      try {
        await cacheOptimierung(eintrag)
      } catch (err) {
        console.warn('Offline-Cache nicht aktualisiert:', err)
      }
    },
    [queryClient, vacations]
  )
}
