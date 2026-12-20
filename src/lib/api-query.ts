/**
 * Fetch-Helfer für TanStack-Query-`queryFn`s (#246).
 */
import { fetchAndCache } from '@/lib/offline-sync'
import { isApiErrorCode, type ApiErrorCode, type ApiFieldError } from '@/lib/api-error-codes'
import { anfrageFehlgeschlagenText, apiFehlertext } from '@/lib/api-fehlertext'

/**
 * Fehler eines API-Aufrufs (`{ success: false, code, error }` oder HTTP-Fehler).
 * `code` zum Übersetzen (#347); `message` ist bereits der Anzeigetext (#414: fachliche Codes übersetzt,
 * sonst der Text des Servers).
 */
export class ApiQueryError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: ApiErrorCode,
    readonly fields?: ApiFieldError[]
  ) {
    super(message)
    this.name = 'ApiQueryError'
  }
}

/** Lädt `{ success, data }` von einer API-Route und wirft bei Fehler. */
export async function fetchApiData<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  let json: {
    success?: boolean
    data?: T
    error?: string
    code?: unknown
    fields?: ApiFieldError[]
  } = {}
  try {
    json = (await res.json()) as typeof json
  } catch {
    /* kein JSON */
  }
  if (!res.ok || !json.success || json.data === undefined) {
    throw new ApiQueryError(
      apiFehlertext(json) ?? anfrageFehlgeschlagenText(res.status),
      res.status,
      isApiErrorCode(json.code) ? json.code : undefined,
      Array.isArray(json.fields) ? json.fields : undefined
    )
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
