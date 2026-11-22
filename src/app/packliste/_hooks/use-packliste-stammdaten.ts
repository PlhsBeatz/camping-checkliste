'use client'

/**
 * Stammdaten der Packliste (#245/#246): Ausrüstung, Kategorien, Hauptkategorien, Rastplätze.
 * Laden per TanStack Query mit IndexedDB-Fallback; geteilt mit anderen Seiten über `queryKeys`.
 */
import { useCallback, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Rastplatz } from '@/lib/db/types'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import {
  useCategoriesQuery,
  useEquipmentItemsQuery,
  useMainCategoriesQuery,
} from '@/hooks/use-stammdaten-queries'

export type { CategoryWithMain } from '@/hooks/use-stammdaten-queries'

const EMPTY_RASTPLAETZE: Rastplatz[] = []

export function usePacklisteStammdaten() {
  const queryClient = useQueryClient()

  const equipment = useEquipmentItemsQuery()
  const categories = useCategoriesQuery()
  const mainCategories = useMainCategoriesQuery()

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
