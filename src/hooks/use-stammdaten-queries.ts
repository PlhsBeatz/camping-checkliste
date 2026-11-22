'use client'

/**
 * Gemeinsame Stammdaten-Queries (#246). Jeder Query-Key hat genau eine Lade-Logik –
 * Seiten teilen sich so Cache und Deduplizierung (z. B. Kategorien in Packliste und
 * Einstellungen).
 */
import type {
  Campingplatz,
  Vacation,
  Category,
  EquipmentItem,
  MainCategory,
  TransportVehicle,
} from '@/lib/db/types'
import { useOfflineApiQuery } from '@/hooks/use-offline-api-query'
import { queryKeys } from '@/lib/query-keys'
import {
  getCachedCampingplaetze,
  getCachedVacations,
  getCachedCategories,
  getCachedEquipment,
  getCachedMainCategories,
  getCachedTransportVehicles,
} from '@/lib/offline-sync'
import {
  cacheCampingplaetze,
  cacheVacations,
  cacheCategories,
  cacheEquipment,
  cacheMainCategories,
  cacheTransportVehicles,
} from '@/lib/offline-db'

export interface CategoryWithMain extends Category {
  hauptkategorie_titel: string
}

export function useVacationsQuery(opts?: { enabled?: boolean }) {
  return useOfflineApiQuery<Vacation[]>({
    queryKey: queryKeys.vacations.list,
    url: '/api/vacations',
    init: { cache: 'no-store' },
    cacheWrite: cacheVacations,
    cacheRead: getCachedVacations,
    empty: [],
    enabled: opts?.enabled,
  })
}

export function useCampingplaetzeQuery() {
  return useOfflineApiQuery<Campingplatz[]>({
    queryKey: queryKeys.campingplaetze.list,
    url: '/api/campingplaetze',
    cacheWrite: cacheCampingplaetze,
    cacheRead: getCachedCampingplaetze,
    empty: [],
  })
}

export function useEquipmentItemsQuery() {
  return useOfflineApiQuery<EquipmentItem[]>({
    queryKey: queryKeys.equipment.list,
    url: '/api/equipment-items',
    init: { cache: 'no-store' },
    cacheWrite: cacheEquipment,
    cacheRead: getCachedEquipment,
    empty: [],
  })
}

export function useCategoriesQuery() {
  return useOfflineApiQuery<CategoryWithMain[]>({
    queryKey: queryKeys.categories.list,
    url: '/api/categories',
    cacheWrite: cacheCategories,
    cacheRead: async () => (await getCachedCategories()) as CategoryWithMain[],
    empty: [],
  })
}

export function useMainCategoriesQuery() {
  return useOfflineApiQuery<MainCategory[]>({
    queryKey: queryKeys.mainCategories.list,
    url: '/api/main-categories',
    cacheWrite: cacheMainCategories,
    cacheRead: getCachedMainCategories,
    empty: [],
  })
}

export function useTransportVehiclesQuery() {
  return useOfflineApiQuery<TransportVehicle[]>({
    queryKey: queryKeys.transportVehicles.list,
    url: '/api/transport-vehicles',
    cacheWrite: cacheTransportVehicles,
    cacheRead: getCachedTransportVehicles,
    empty: [],
  })
}
