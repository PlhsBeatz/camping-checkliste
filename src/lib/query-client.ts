/**
 * TanStack Query – zentrale Konfiguration (#246).
 *
 * Abstimmung mit Offline-Queue und Free Tier:
 * - `networkMode: 'offlineFirst'`: Die queryFn läuft auch offline einmal an, damit sie per
 *   `offlineQueryFn` auf den IndexedDB-Cache (Dexie) zurückfallen kann. Erst danach pausiert
 *   Query bis zum Reconnect.
 * - `refetchOnReconnect`: ersetzt `useReconnectRefetch` – nur für Queries, die gerade
 *   angezeigt werden. Das Senden der Offline-Outbox bleibt bei `OfflineBanner`.
 * - `refetchOnWindowFocus: false`: kein Refetch bei jedem Resume, schützt Workers Free
 *   (CPU, 1102). Einzelne leichte Queries dürfen es pro Query einschalten.
 * - Mutationen laufen weiter über `useOptimisticMutation` (Outbox); danach Cache per
 *   `setQueryData`/`invalidateQueries` aktualisieren.
 */
import { QueryClient } from '@tanstack/react-query'

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: 'offlineFirst',
        /** Daten gelten 2 min als frisch – Seitenwechsel hin und zurück lösen keinen Fetch aus. */
        staleTime: 2 * 60_000,
        /** Ungenutzte Daten 30 min im Speicher halten (schneller Rücksprung ohne Skeleton). */
        gcTime: 30 * 60_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        /** Ein Retry genügt; der Offline-Fallback greift ohnehin in der queryFn. */
        retry: 1,
      },
      mutations: {
        networkMode: 'offlineFirst',
        retry: 0,
      },
    },
  })
}
