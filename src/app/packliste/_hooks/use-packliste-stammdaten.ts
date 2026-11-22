'use client'

/**
 * Stammdaten der Packliste (#245/#246): Ausrüstung, Kategorien, Hauptkategorien, Rastplätze.
 * Laden per TanStack Query mit IndexedDB-Fallback; geteilt mit anderen Seiten über `queryKeys`.
 */
import { useCallback, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Category, EquipmentItem, MainCategory, Rastplatz } from '@/lib/db/types'
import { useOfflineApiQuery } from '@/hooks/use-offline-api-query'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { getCachedCategories, getCachedEquipment, getCachedMainCategories } from '@/lib/offline-sync'
import { cacheCategories, cacheEquipment, cacheMainCategories } from '@/lib/offline-db'

export interface CategoryWithMain extends Category {
  hauptkategorie_titel: string
}

const EMPTY_RASTPLAETZE: Rastplatz[] = []

export function usePacklisteStammdaten() {
  const queryClient = useQueryClient()

  const equipment = useOfflineApiQuery<EquipmentItem[]>({
    queryKey: queryKeys.equipment.list,
    url: '/api/equipment-items',
    init: { cache: 'no-store' },
    cacheWrite: cacheEquipment,
    cacheRead: getCachedEquipment,
    empty: [],
  })

  const categories = useOfflineApiQuery<CategoryWithMain[]>({
    queryKey: queryKeys.categories.list,
    url: '/api/categories',
    cacheWrite: cacheCategories,
    cacheRead: async () => (await getCachedCategories()) as CategoryWithMain[],
    empty: [],
  })

  const mainCategories = useOfflineApiQuery<MainCategory[]>({
    queryKey: queryKeys.mainCategories.list,
    url: '/api/main-categories',
    cacheWrite: cacheMainCategories,
    cacheRead: getCachedMainCategories,
    empty: [],
  })

  const rastplaetzeKey = queryKeys.rastplaetze.list(false)
  const { data: rastplaetze = EMPTY_RASTPLAETZE } = useQuery({
    queryKey: rastplaetzeKey,
    queryFn: () => fetchApiData<Rastplatz[]>('/api/rastplaetze'),
  })

  // Rastplatz aus der Reise-Ansicht gespeichert → in den Cache übernehmen
  useEffect(() => {
    const onSaved = (event: Event) => {
      const saved = (event as CustomEvent<Rastplatz>).detail
      if (!saved?.id) return
      queryClient.setQueryData<Rastplatz[]>(queryKeys.rastplaetze.list(false), (prev) => [
        ...(prev ?? []).filter((x) => x.id !== saved.id),
        saved,
      ])
    }
    window.addEventListener('rastplatz-saved', onSaved)
    return () => window.removeEventListener('rastplatz-saved', onSaved)
  }, [queryClient])

  const refetchEquipment = equipment.refetch
  /** Ausrüstung sofort neu laden (unabhängig von `staleTime`), z. B. beim Öffnen des Add-Dialogs. */
  const refreshEquipmentItems = useCallback(async () => {
    await refetchEquipment()
  }, [refetchEquipment])

  return {
    equipmentItems: equipment.data,
    refreshEquipmentItems,
    categories: categories.data,
    mainCategories: mainCategories.data,
    rastplaetze,
  }
}
