'use client'

/** Urlaubsliste für die Packliste (#245/#246) – Query mit IndexedDB-Fallback. */
import type { Vacation } from '@/lib/db/types'
import { useOfflineApiQuery } from '@/hooks/use-offline-api-query'
import { queryKeys } from '@/lib/query-keys'
import { getCachedVacations } from '@/lib/offline-sync'
import { cacheVacations } from '@/lib/offline-db'

export function usePacklisteVacations() {
  const { data: vacations, isPending } = useOfflineApiQuery<Vacation[]>({
    queryKey: queryKeys.vacations.list,
    url: '/api/vacations',
    init: { cache: 'no-store' },
    cacheWrite: cacheVacations,
    cacheRead: getCachedVacations,
    empty: [],
  })
  return { vacations, isPending }
}
