/**
 * Fetch-Helfer für TanStack-Query-`queryFn`s (#246).
 */
import { fetchAndCache } from '@/lib/offline-sync'

/** Fehler eines API-Aufrufs (`{ success: false, error }` oder HTTP-Fehler). */
export class ApiQueryError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message)
    this.name = 'ApiQueryError'
  }
}

/** Lädt `{ success, data }` von einer API-Route und wirft bei Fehler. */
export async function fetchApiData<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  let json: { success?: boolean; data?: T; error?: string } = {}
  try {
    json = (await res.json()) as typeof json
  } catch {
    /* kein JSON */
  }
  if (!res.ok || !json.success || json.data === undefined) {
    throw new ApiQueryError(json.error ?? `Anfrage fehlgeschlagen (${res.status})`, res.status)
  }
  return json.data
}

/**
 * `queryFn` mit Offline-Fallback: online laden und in IndexedDB schreiben; bei Netzwerkfehler
 * oder offline aus dem Cache lesen. Wirft nur, wenn weder Netz noch Cache etwas liefern.
 */
export function offlineQueryFn<T>(opts: {
  url: string
  cacheWrite: (data: T) => Promise<void>
  cacheRead?: () => Promise<T | null>
  init?: RequestInit
  /** Zeitstempel-Parameter anhängen (umgeht HTTP-/Service-Worker-Caches) */
  cacheBust?: boolean
}): () => Promise<T> {
  return async () => {
    const url = opts.cacheBust
      ? `${opts.url}${opts.url.includes('?') ? '&' : '?'}_=${Date.now()}`
      : opts.url
    const { data, ok } = await fetchAndCache<T>(url, opts.cacheWrite, opts.cacheRead, opts.init)
    if (!ok || data === null) throw new ApiQueryError(`Laden fehlgeschlagen: ${opts.url}`)
    return data
  }
}
