'use client'

import { useCallback, useRef } from 'react'
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { offlineQueryFn } from '@/lib/api-query'

/**
 * `useQuery` für API-Lesepfade mit IndexedDB-Fallback (#246).
 *
 * - online: lädt `url`, schreibt per `cacheWrite` in Dexie
 * - offline/Fehler: liest per `cacheRead` (leere Arrays gelten als „kein Cache“)
 * - Reconnect-Refetch übernimmt TanStack Query (`refetchOnReconnect`)
 *
 * `setData` aktualisiert den Query-Cache nach Mutationen (optimistisch oder mit der
 * Server-Antwort) – Ersatz für das bisherige `setItems` aus `useState`.
 */
export function useOfflineApiQuery<T>(opts: {
  queryKey: QueryKey
  url: string
  cacheWrite: (data: T) => Promise<void>
  cacheRead?: () => Promise<T | null | undefined>
  /** Wert für `data`, solange nichts geladen ist, und Ausgangswert für `setData`. */
  empty: T
  enabled?: boolean
  /** z. B. `{ cache: 'no-store' }` */
  init?: RequestInit
  /** Zeitstempel-Parameter anhängen (umgeht HTTP-/Service-Worker-Caches) */
  cacheBust?: boolean
}) {
  const { queryKey, url, cacheWrite, cacheRead, enabled, init, cacheBust } = opts
  /** Erster `empty`-Wert bleibt referenzstabil (sonst neues `[]` pro Render → Effekt-Schleifen). */
  const emptyRef = useRef(opts.empty)
  const empty = emptyRef.current
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey,
    enabled,
    queryFn: offlineQueryFn<T>({
      url,
      init,
      cacheBust,
      cacheWrite,
      cacheRead: cacheRead
        ? async () => {
            const cached = await cacheRead()
            if (cached == null) return null
            if (Array.isArray(cached) && cached.length === 0) return null
            return cached
          }
        : undefined,
    }),
  })

  const keyHash = JSON.stringify(queryKey)
  /** Wie ein `useState`-Setter: neuer Wert oder Updater auf dem aktuellen Stand. */
  const setData = useCallback(
    (update: T | ((prev: T) => T)) => {
      queryClient.setQueryData<T>(JSON.parse(keyHash) as QueryKey, (prev) =>
        typeof update === 'function' ? (update as (p: T) => T)(prev ?? empty) : update
      )
    },
    [queryClient, keyHash, empty]
  )

  const cacheWriteRef = useRef(cacheWrite)
  cacheWriteRef.current = cacheWrite
  /**
   * Wie `setData`, schreibt den neuen Stand aber auch in den Offline-Cache (#431). Nach Schreibzugriffen
   * vor einem `refetch` nutzen: Scheitert das Nachladen, liefert der Cache sonst den alten Stand zurück.
   */
  const setDataAndCache = useCallback(
    async (update: (prev: T) => T): Promise<void> => {
      const next = update(queryClient.getQueryData<T>(JSON.parse(keyHash) as QueryKey) ?? empty)
      setData(next)
      try {
        await cacheWriteRef.current(next)
      } catch (err) {
        console.warn('Offline-Cache nicht aktualisiert:', err)
      }
    },
    [queryClient, keyHash, empty, setData]
  )

  return { ...query, data: query.data ?? empty, setData, setDataAndCache }
}
