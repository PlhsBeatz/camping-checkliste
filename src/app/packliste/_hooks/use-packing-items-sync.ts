'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { PackingItem } from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import { packingItemsEqual } from '@/lib/packing-items-equal'
import {
  getPackingItemsMemory,
  loadLocalPackingItems,
  setPackingItemsMemory,
  snapshotPackingItemsToMemory,
} from '@/lib/packing-items-memory'
import { usePackingSync } from '@/hooks/use-packing-sync'
import type { PackingSyncMessage } from '@/lib/packing-sync'
import { applyPackingSyncPatches } from '@/lib/packing-sync-apply'
import { findeFremdeAenderungen, type FremdeAenderungen } from '@/lib/packing-fremde-aenderungen'
import { erstelleSyncNachholer, type SyncNachholer } from '@/lib/packing-sync-nachholen'
import {
  fetchAndCache,
  getCachedPackingItems,
  subscribeToOnlineStatus,
  getSyncQueueCount,
  OUTBOX_CHANGED_EVENT_NAME,
  OUTBOX_SYNCED_EVENT_NAME,
  EQUIPMENT_CHANGED_EVENT_NAME,
} from '@/lib/offline-sync'
import { cachePackingItems } from '@/lib/offline-db'

/** Mehrere Refetch-Auslöser (Reconnect, Outbox, WS) zu einem UI-Update bündeln. */
const PACKING_REFRESH_DEBOUNCE_MS = 400
/** Mindestabstand zwischen Post-Reconnect-Refreshes (verhindert doppeltes Laden). */
const POST_RECONNECT_REFRESH_GAP_MS = 2500
/** So lange ist eine Änderung von einem anderen Gerät hervorgehoben. */
const FREMD_HERVORHEBEN_MS = 1200
const KEINE_FREMDEN: FremdeAenderungen = new Map()
/** Nach einem Refresh: WS-Events so lange zurückhalten (Sync sendet viele packing-list-changed). */
const WS_FETCH_COOLDOWN_MS = 6000

/**
 * Packlisten-Einträge laden und aktuell halten (#245) – unverändert aus der Seite übernommen:
 * - Versionszähler gegen veraltete Antworten, Debounce und In-Flight-Bündelung
 * - WebSocket-Deltas (`usePackingSync`), Reconnect- und Outbox-Refresh mit Cooldowns
 * - Spiegelung in Memory und IndexedDB (Remount, Offline)
 * - `pendingMutationsRef`: solange eigene Mutationen laufen, keine Server-Stände übernehmen –
 *   Nachrichten anderer Geräte warten im Nachholer und folgen danach (#554)
 */
export function usePackingItemsSync({
  selectedVacationId,
  refreshEquipmentItems,
}: {
  selectedVacationId: string | null
  refreshEquipmentItems: () => Promise<void>
}) {
  const [packingItems, setPackingItems] = useState<PackingItem[]>([])
  const packingItemsRef = useRef(packingItems)
  packingItemsRef.current = packingItems
  /** Einmal Inhalt für diesen Urlaub gehabt – leere Meldung nur dann, nicht während Hintergrund-Sync. */
  const packingHadContentRef = useRef(false)
  const packingListReadyVacationIdRef = useRef<string | null>(null)
  /** Urlaub, dessen Einträge mindestens einmal geladen sind – vorher Skeleton statt Leer-Meldung (#516). */
  const [geladenFuerUrlaub, setGeladenFuerUrlaub] = useState<string | null>(null)
  // Versionszähler: veraltete Fetch-Antworten ignorieren (verhindert Race bei schnellem Abhaken)
  const fetchPackingVersionRef = useRef(0)
  const packingRefreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const packingRefreshInFlightRef = useRef<Promise<void> | null>(null)
  const wsRefreshSuppressUntilRef = useRef(0)
  const postReconnectRefreshUntilRef = useRef(0)
  const lastPackingFetchAtRef = useRef(0)

  // Zähler ausstehender eigener Mutationen: Refetch nur wenn 0 (Änderung von anderem Gerät
  // oder alle eigenen PUTs abgeschlossen – verhindert partielle Daten bei schnellem Abhaken)
  const pendingMutationsRef = useRef(0)
  const nachholerRef = useRef<SyncNachholer | null>(null)

  /** Gerade von anderen Geräten geänderte Einträge – nur kurz, für die Hervorhebung */
  const [fremdeAenderungen, setFremdeAenderungen] = useState(KEINE_FREMDEN)
  const meldeFremde = useCallback((nachher: PackingItem[]) => {
    const neu = findeFremdeAenderungen(packingItemsRef.current, nachher)
    if (neu.size > 0) setFremdeAenderungen((prev) => new Map([...prev, ...neu]))
  }, [])
  useEffect(() => {
    if (fremdeAenderungen.size === 0) return
    const timer = setTimeout(() => setFremdeAenderungen(KEINE_FREMDEN), FREMD_HERVORHEBEN_MS)
    return () => clearTimeout(timer)
  }, [fremdeAenderungen])

  const applyPackingItemsFromFetch = useCallback(
    (next: PackingItem[], gestartetUm?: number) => {
      if (!selectedVacationId) return
      // Server-Stand: „Liste geändert“-Meldungen von vor dem Abruf sind damit erledigt
      if (gestartetUm !== undefined && !(next.length === 0 && pendingMutationsRef.current > 0)) {
        nachholerRef.current?.abgerufen(gestartetUm)
      }
      packingListReadyVacationIdRef.current = selectedVacationId
      setGeladenFuerUrlaub(selectedVacationId)
      setPackingItems((prev) => {
        // Leere Antwort während eigener laufender Mutation nicht übernehmen (Race).
        if (next.length === 0 && prev.length > 0 && pendingMutationsRef.current > 0) {
          return prev
        }
        if (packingItemsEqual(prev, next)) return prev
        setPackingItemsMemory(selectedVacationId, next)
        if (next.length > 0) {
          packingHadContentRef.current = true
        }
        lastPackingFetchAtRef.current = Date.now()
        return next
      })
    },
    [selectedVacationId]
  )

  const refetchPackingItemsFromServer = useCallback(async () => {
    if (!selectedVacationId) return
    const gestartetUm = Date.now()
    try {
      const itemsRes = await fetch(`/api/packing-items?vacationId=${selectedVacationId}`, {
        cache: 'no-store',
      })
      const itemsData = (await itemsRes.json()) as ApiResponse<PackingItem[]>
      if (itemsData.success && itemsData.data) {
        applyPackingItemsFromFetch(itemsData.data, gestartetUm)
      }
    } catch (error) {
      console.error('Failed to refetch packing items:', error)
    }
  }, [selectedVacationId, applyPackingItemsFromFetch])

  /** Beim Offline-Wechsel: sichtbare Liste sofort in Memory/IDB sichern, bevor async Fetches enden.
   *  Kein `setPackingItems` – die UI zeigt die Liste bereits, ein erneutes Setzen ist überflüssig. */
  const preservePackingSnapshot = useCallback((vacationId: string): boolean => {
    const current = packingItemsRef.current
    if (current.length === 0) return false
    packingHadContentRef.current = true
    snapshotPackingItemsToMemory(vacationId, current)
    void cachePackingItems(vacationId, current)
    return true
  }, [])

  const restorePackingFromLocal = useCallback(
    async (vacationId: string, version: number) => {
      if (preservePackingSnapshot(vacationId)) return
      const local = await loadLocalPackingItems(vacationId)
      if (version !== fetchPackingVersionRef.current) return
      if (local) applyPackingItemsFromFetch(local)
      setGeladenFuerUrlaub(vacationId)
    },
    [applyPackingItemsFromFetch, preservePackingSnapshot]
  )

  // Fetch Packing Items: offline nur lokal; online Server inkl. leerer Liste als Wahrheit
  const fetchPackingItemsNow = useCallback(async () => {
    if (!selectedVacationId) return
    const vacationId = selectedVacationId
    const myVersion = ++fetchPackingVersionRef.current
    const gestartetUm = Date.now()

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await restorePackingFromLocal(vacationId, myVersion)
        return
      }

      const { data, fromCache, ok } = await fetchAndCache<PackingItem[]>(
        `/api/packing-items?vacationId=${vacationId}`,
        (items) => cachePackingItems(vacationId, items),
        () => getCachedPackingItems(vacationId),
        { cache: 'no-store' }
      )
      if (myVersion !== fetchPackingVersionRef.current) return

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await restorePackingFromLocal(vacationId, myVersion)
        return
      }

      // Autoritative Server-Antwort (auch leere Packliste nach Löschen des letzten Eintrags)
      if (ok && data !== null && !fromCache) {
        applyPackingItemsFromFetch(data, gestartetUm)
        return
      }

      if (data !== null && data.length > 0) {
        applyPackingItemsFromFetch(data)
        return
      }

      await restorePackingFromLocal(vacationId, myVersion)
    } finally {
      if (myVersion === fetchPackingVersionRef.current) {
        packingListReadyVacationIdRef.current = vacationId
        setGeladenFuerUrlaub(vacationId)
      }
    }
  }, [selectedVacationId, applyPackingItemsFromFetch, restorePackingFromLocal])

  const runPackingRefresh = useCallback(async () => {
    if (packingRefreshInFlightRef.current) {
      return packingRefreshInFlightRef.current
    }
    const run = fetchPackingItemsNow()
    packingRefreshInFlightRef.current = run
    void run.finally(() => {
      if (packingRefreshInFlightRef.current === run) {
        packingRefreshInFlightRef.current = null
      }
    })
    return run
  }, [fetchPackingItemsNow])

  const schedulePackingRefresh = useCallback(
    (delayMs = PACKING_REFRESH_DEBOUNCE_MS) => {
      if (packingRefreshDebounceRef.current) {
        clearTimeout(packingRefreshDebounceRef.current)
      }
      packingRefreshDebounceRef.current = setTimeout(() => {
        packingRefreshDebounceRef.current = null
        void runPackingRefresh()
      }, delayMs)
    },
    [runPackingRefresh]
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onEquipmentChanged = () => {
      void refreshEquipmentItems()
      schedulePackingRefresh()
    }
    window.addEventListener(EQUIPMENT_CHANGED_EVENT_NAME, onEquipmentChanged)
    return () => window.removeEventListener(EQUIPMENT_CHANGED_EVENT_NAME, onEquipmentChanged)
  }, [refreshEquipmentItems, schedulePackingRefresh])

  /** Nach Reconnect/Outbox höchstens ein gebündelter Packlisten-Refresh. */
  const schedulePostReconnectRefresh = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    const now = Date.now()
    if (now < postReconnectRefreshUntilRef.current) return
    postReconnectRefreshUntilRef.current = now + POST_RECONNECT_REFRESH_GAP_MS
    wsRefreshSuppressUntilRef.current = now + WS_FETCH_COOLDOWN_MS
    schedulePackingRefresh(PACKING_REFRESH_DEBOUNCE_MS)
  }, [schedulePackingRefresh])

  useEffect(() => {
    return () => {
      if (packingRefreshDebounceRef.current) {
        clearTimeout(packingRefreshDebounceRef.current)
      }
    }
  }, [])

  // Optimistische Änderungen: Memory + IndexedDB (Remount & Offline)
  useEffect(() => {
    if (!selectedVacationId) return
    if (packingItems.length > 0) {
      packingHadContentRef.current = true
      setPackingItemsMemory(selectedVacationId, packingItems)
      void cachePackingItems(selectedVacationId, packingItems)
      return
    }
    // Nach bekanntem Inhalt: leere Liste auch lokal persistieren (letzter Eintrag gelöscht)
    if (packingHadContentRef.current) {
      setPackingItemsMemory(selectedVacationId, [])
      void cachePackingItems(selectedVacationId, [])
    }
  }, [selectedVacationId, packingItems])

  useEffect(() => {
    if (!selectedVacationId) return
    const mem = getPackingItemsMemory(selectedVacationId)
    packingHadContentRef.current = (mem?.length ?? 0) > 0
  }, [selectedVacationId])

  const fetchPackingItemsNowRef = useRef(fetchPackingItemsNow)
  fetchPackingItemsNowRef.current = fetchPackingItemsNow

  useEffect(() => {
    if (!selectedVacationId) return
    void fetchPackingItemsNowRef.current()
  }, [selectedVacationId])

  // WebSocket: Delta-Patches lokal mergen (kein D1-Full-Fetch); sonst Full-Reload.
  // Was gerade nicht übernommen werden darf, holt der Nachholer später nach.
  useEffect(() => {
    if (!selectedVacationId) return
    const vacationId = selectedVacationId
    const nachholer = erstelleSyncNachholer({
      istOffline: () => !navigator.onLine,
      istBeschaeftigt: () =>
        pendingMutationsRef.current > 0 ||
        packingRefreshInFlightRef.current !== null ||
        packingListReadyVacationIdRef.current !== vacationId,
      sperreMs: () => wsRefreshSuppressUntilRef.current - Date.now(),
      abrufPauseMs: () => lastPackingFetchAtRef.current + WS_FETCH_COOLDOWN_MS - Date.now(),
      wendePatchesAn: (patches) => {
        meldeFremde(applyPackingSyncPatches(packingItemsRef.current, patches))
        setPackingItems((prev) => applyPackingSyncPatches(prev, patches))
      },
      ladeNach: async (istAktuell) => {
        // Eigene Änderungen noch nicht beim Server: sonst käme der alte Stand zurück
        if ((await getSyncQueueCount()) > 0) return 'wartet'
        const vorher = packingItemsRef.current
        const gestartetUm = Date.now()
        const res = await fetch(`/api/packing-items?vacationId=${vacationId}`, { cache: 'no-store' })
        const json = (await res.json()) as ApiResponse<PackingItem[]>
        if (!json.success || !json.data) return 'fehler'
        if (!istAktuell()) return 'ok'
        // Inzwischen abgehakt: Antwort kann älter sein, der eigene Haken spränge zurück
        if (pendingMutationsRef.current > 0 || packingItemsRef.current !== vorher) return 'veraltet'
        meldeFremde(json.data)
        applyPackingItemsFromFetch(json.data, gestartetUm)
        return 'ok'
      },
    })
    nachholerRef.current = nachholer
    const anstossen = () => nachholer.anstossen()
    window.addEventListener('online', anstossen)
    window.addEventListener(OUTBOX_CHANGED_EVENT_NAME, anstossen)
    window.addEventListener(OUTBOX_SYNCED_EVENT_NAME, anstossen)
    return () => {
      window.removeEventListener('online', anstossen)
      window.removeEventListener(OUTBOX_CHANGED_EVENT_NAME, anstossen)
      window.removeEventListener(OUTBOX_SYNCED_EVENT_NAME, anstossen)
      nachholer.beende()
      nachholerRef.current = null
    }
  }, [selectedVacationId, applyPackingItemsFromFetch, meldeFremde])

  const handlePackingSyncUpdate = useCallback((message?: PackingSyncMessage, empfangenUm?: number) => {
    nachholerRef.current?.melde(message ?? { type: 'packing-list-changed' }, empfangenUm ?? Date.now())
  }, [])
  usePackingSync(selectedVacationId, handlePackingSyncUpdate)

  // Bei Reconnect: Sync über OfflineBanner; hier nur gebündelter Daten-Refresh (kein doppeltes processSyncQueue)
  useEffect(() => {
    let initial = true
    let lastOnline =
      typeof navigator !== 'undefined' ? navigator.onLine : true
    return subscribeToOnlineStatus((online) => {
      if (initial) {
        initial = false
        lastOnline = online
        return
      }
      if (!online && lastOnline) {
        fetchPackingVersionRef.current += 1
        if (packingRefreshDebounceRef.current) {
          clearTimeout(packingRefreshDebounceRef.current)
          packingRefreshDebounceRef.current = null
        }
        packingRefreshInFlightRef.current = null
        if (selectedVacationId) {
          void restorePackingFromLocal(
            selectedVacationId,
            fetchPackingVersionRef.current
          )
        }
      }
      if (online && !lastOnline) {
        wsRefreshSuppressUntilRef.current = Date.now() + WS_FETCH_COOLDOWN_MS
        // Während der Offline-Zeit verpasst der WebSocket Änderungen anderer Geräte.
        // Deshalb beim Reconnect einmal gebündelt nachladen – der Merge über
        // applyPackingItemsFromFetch ersetzt die Liste nur bei echten Änderungen und
        // animiert ausschließlich die geänderten Einträge (kein Neuaufbau).
        // Ausnahme: Stehen eigene Änderungen aus, kommt der Refresh erst NACH dem
        // Outbox-Sync (OUTBOX_SYNCED) – sonst würde der Server kurz den alten Stand
        // zurückspielen, bevor die eigenen Mutationen gepusht sind.
        void getSyncQueueCount().then((count) => {
          if (count === 0) schedulePostReconnectRefresh()
        })
      }
      lastOnline = online
    })
  }, [selectedVacationId, restorePackingFromLocal, schedulePostReconnectRefresh])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onOutboxSynced = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      wsRefreshSuppressUntilRef.current = Date.now() + WS_FETCH_COOLDOWN_MS
      schedulePostReconnectRefresh()
    }
    window.addEventListener(OUTBOX_SYNCED_EVENT_NAME, onOutboxSynced)
    return () => window.removeEventListener(OUTBOX_SYNCED_EVENT_NAME, onOutboxSynced)
  }, [schedulePostReconnectRefresh])

  return {
    packingItems,
    setPackingItems,
    packingItemsRef,
    packingHadContentRef,
    packingListReadyVacationIdRef,
    geladenFuerUrlaub,
    pendingMutationsRef,
    applyPackingItemsFromFetch,
    refetchPackingItemsFromServer,
    fremdeAenderungen,
  }
}
