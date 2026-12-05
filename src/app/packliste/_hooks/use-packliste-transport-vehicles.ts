'use client'

/**
 * Transportmittel für die Packliste (#245): Auswahl des Urlaubs ∪ bereits in der Packliste
 * verwendete Fahrzeuge; offline aus IndexedDB.
 */
import { useEffect, useMemo, useState } from 'react'
import type { ApiResponse } from '@/lib/api-types'
import type { PackingItem, TransportVehicle } from '@/lib/db/types'
import {
  cacheVacationTransports,
  getCachedTransportVehicles,
  getCachedVacationTransportIds,
} from '@/lib/offline-sync'
import { cacheTransportVehicles } from '@/lib/offline-db'
import { compareText } from '@/lib/i18n/format'

export function usePacklisteTransportVehicles(
  selectedVacationId: string | null,
  packingItems: PackingItem[]
): TransportVehicle[] {
  const [transportVehicles, setTransportVehicles] = useState<TransportVehicle[]>([])

  const usedTransportIdsKey = useMemo(() => {
    const ids = new Set<string>()
    for (const p of packingItems) {
      if (p.transport_id) ids.add(p.transport_id)
      for (const m of p.mitreisende ?? []) {
        if (m.transport_id) ids.add(m.transport_id)
      }
    }
    return [...ids].sort().join(',')
  }, [packingItems])

  // Fetch Transport Vehicles (Urlaubsauswahl ∪ bereits in Packliste verwendete)
  useEffect(() => {
    const fetchTransportVehicles = async () => {
      try {
        const res = await fetch('/api/transport-vehicles')
        const data = (await res.json()) as ApiResponse<TransportVehicle[]>
        if (!data.success || !data.data) return
        let list = data.data
        await cacheTransportVehicles(data.data)

        if (selectedVacationId) {
          try {
            const vtRes = await fetch(
              `/api/vacations/transports?vacationId=${selectedVacationId}`
            )
            const vtData = (await vtRes.json()) as ApiResponse<{
              transportIds: string[]
              allVehicles: TransportVehicle[]
              mitreisendeSitz?: Record<string, string | null>
            }>
            if (vtData.success && vtData.data) {
              await cacheVacationTransports(
                selectedVacationId,
                vtData.data.transportIds,
                vtData.data.mitreisendeSitz ?? {}
              )
              const byId = new Map(data.data.map((v) => [v.id, v]))
              for (const v of vtData.data.allVehicles ?? []) byId.set(v.id, v)
              const vacationIds = new Set(vtData.data.transportIds)
              const usedIds = new Set(
                usedTransportIdsKey ? usedTransportIdsKey.split(',') : []
              )
              const unionIds = new Set([...vacationIds, ...usedIds])
              if (unionIds.size > 0) {
                list = [...unionIds]
                  .map((id) => byId.get(id))
                  .filter((v): v is TransportVehicle => !!v)
                  .sort((a, b) => a.name.localeCompare(b.name))
              }
            }
          } catch {
            const cachedIds = await getCachedVacationTransportIds(selectedVacationId)
            if (cachedIds.length > 0) {
              const byId = new Map(data.data.map((v) => [v.id, v]))
              const usedIds = new Set(
                usedTransportIdsKey ? usedTransportIdsKey.split(',') : []
              )
              const unionIds = new Set([...cachedIds, ...usedIds])
              list = [...unionIds]
                .map((id) => byId.get(id))
                .filter((v): v is TransportVehicle => !!v)
                .sort((a, b) => compareText(a.name, b.name))
            }
          }
        }

        setTransportVehicles(list)
      } catch (error) {
        console.error('Failed to fetch transport vehicles:', error)
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const cached = await getCachedTransportVehicles()
          if (cached.length === 0) return
          if (selectedVacationId) {
            const cachedIds = await getCachedVacationTransportIds(selectedVacationId)
            if (cachedIds.length > 0) {
              const byId = new Map(cached.map((v) => [v.id, v]))
              const usedIds = new Set(
                usedTransportIdsKey ? usedTransportIdsKey.split(',') : []
              )
              const unionIds = new Set([...cachedIds, ...usedIds])
              setTransportVehicles(
                [...unionIds]
                  .map((id) => byId.get(id))
                  .filter((v): v is TransportVehicle => !!v)
                  .sort((a, b) => compareText(a.name, b.name))
              )
              return
            }
          }
          setTransportVehicles(cached)
        }
      }
    }
    fetchTransportVehicles()
  }, [selectedVacationId, usedTransportIdsKey])

  return transportVehicles
}
