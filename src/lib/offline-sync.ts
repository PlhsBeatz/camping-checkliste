/**
 * Offline-Sync: Netzwerkstatus, Cache-Fill, Sync-Queue (Last-Write-Wins) und SWR-Helper.
 * Mutationen, die offline angestoßen werden, landen in der `syncQueue` und werden bei
 * Reconnect über `processSyncQueue` an die jeweilige API geschickt.
 */

import { istModul, type Modul } from '@/lib/module'
import { istTeamGewechselt } from '@/lib/team-guard'
import {
  offlineDb,
  cacheVacations,
  cacheEquipment,
  cacheCategories,
  cacheMainCategories,
  cacheTags,
  cacheTagKategorien,
  cacheMitreisende,
  cacheVacationMitreisende,
  cacheTransportVehicles,
  cacheVacationTransports,
  getCachedVacationTransports,
  cachePackingItems,
  cacheChecklisten,
  cacheOptimierungen,
  cacheLastPosition,
  cachePackStatus,
  cacheCampingplaetze,
  cacheCampingplatz,
  cacheCampingplatzFotos,
  cacheRoute,
  cacheSegmentRoute,
  cacheHomeLocation,
  cacheAuthUser,
  cacheAlternativeGroups,
  type SyncQueueEntry,
  normalizeCampingplatzForOfflineCache,
} from './offline-db'
import type { PackStatusData } from '@/lib/db/pack-status'
import { GUEST_ROLE, type UserRole } from '@/lib/user-roles'
import { normalizeUserRole } from '@/lib/mandanten/legacy-rollen'
import type {
  Vacation,
  EquipmentItem,
  Category,
  MainCategory,
  Tag,
  TagKategorie,
  Mitreisender,
  MitreisendenGruppe,
  TransportVehicle,
  PackingItem,
  ChecklisteMitStruktur,
  Campingplatz,
  CampingplatzFoto,
  CampingplatzRouteCacheEntry,
  Rastplatz,
  Optimierung,
} from '@/lib/db/types'
import type { VerbrauchMessung, VerbrauchMedium } from '@/lib/db/verbrauch'
import type { Faelligkeit, FaelligkeitVorlage } from '@/lib/db/wartung'
import type { AlternativeGroup } from './packing-alternatives'
import { compareText } from '@/lib/i18n/format'

/** Wie `getPackingItems` in `db/packing.ts` nach dem Merge (Hauptkat → Kategorie → Titel). */
function sortPackingItemsForDisplay(items: PackingItem[]): PackingItem[] {
  return [...items].sort((a, b) => {
    const hkA = a.orderHk ?? 999
    const hkB = b.orderHk ?? 999
    if (hkA !== hkB) return hkA - hkB
    const kA = a.orderK ?? 999
    const kB = b.orderK ?? 999
    if (kA !== kB) return kA - kB
    return compareText(a.was, b.was)
  })
}

// ---------------------------------------------------------------------------
// Netzwerk-Status
// ---------------------------------------------------------------------------

/** Prüft, ob die App online ist (synchron, basierend auf navigator.onLine) */
export function useOnline(): boolean {
  if (typeof window === 'undefined') return true
  return navigator.onLine
}

/** Holt Online-Status und reagiert auf Änderungen */
export function subscribeToOnlineStatus(callback: (online: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = () => callback(navigator.onLine)
  window.addEventListener('online', handler)
  window.addEventListener('offline', handler)
  callback(navigator.onLine)
  return () => {
    window.removeEventListener('online', handler)
    window.removeEventListener('offline', handler)
  }
}

// ---------------------------------------------------------------------------
// Generischer SWR-Helper
// ---------------------------------------------------------------------------

/**
 * Stale-While-Revalidate-Pattern für API-Lesepfade:
 * 1. Versucht im Netzwerk zu laden.
 * 2. Bei Erfolg: Antwort cachen und zurückgeben (`fromCache: false`).
 * 3. Bei Fehler/Offline: aus IndexedDB lesen (`fromCache: true`).
 *
 * `cacheRead` ist optional. Ohne sie verhält sich die Funktion wie ein reines
 * "Network-with-cache-write" und liefert beim Fehler `null` als `data`.
 */
export async function fetchAndCache<T>(
  url: string,
  cacheWrite: (data: T) => Promise<void>,
  cacheRead?: () => Promise<T | null>,
  init?: RequestInit
): Promise<{ data: T | null; fromCache: boolean; ok: boolean }> {
  try {
    const res = await fetch(url, init)
    const json = (await res.json()) as { success?: boolean; data?: T }
    if (res.ok && json.success && json.data !== undefined) {
      try {
        await cacheWrite(json.data)
      } catch (err) {
        console.warn('cacheWrite failed for', url, err)
      }
      return { data: json.data, fromCache: false, ok: true }
    }
  } catch {
    // Netzwerkfehler -> Cache-Fallback
  }
  if (cacheRead) {
    try {
      const cached = await cacheRead()
      if (cached !== null && cached !== undefined) {
        return { data: cached, fromCache: true, ok: true }
      }
    } catch (err) {
      console.warn('cacheRead failed for', url, err)
    }
  }
  return { data: null, fromCache: false, ok: false }
}

export async function fetchAndCacheAlternativeGroups(): Promise<AlternativeGroup[]> {
  const { data } = await fetchAndCache<{ groups?: AlternativeGroup[] }>(
    '/api/packing-alternatives',
    async (d) => {
      await cacheAlternativeGroups(d.groups ?? [])
    },
    async () => ({ groups: await getCachedAlternativeGroups() })
  )
  return data?.groups ?? []
}

// ---------------------------------------------------------------------------
// Hintergrund: Checklisten für Offline vorwärmen
// ---------------------------------------------------------------------------

let checklistenWarmInFlight: Promise<void> | null = null

/**
 * Lädt `/api/checklisten` still und schreibt in IndexedDB (ohne Fallback-Lesen).
 * Mehrere parallele Aufrufe teilen einen Lauf (Dedupe).
 */
export function prefetchChecklistenWarmCache(): Promise<void> {
  if (checklistenWarmInFlight !== null) return checklistenWarmInFlight
  checklistenWarmInFlight = (async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    await fetchAndCache<ChecklisteMitStruktur[]>(
      '/api/checklisten',
      cacheChecklisten,
      undefined,
      { cache: 'no-store' }
    )
  })().finally(() => {
    checklistenWarmInFlight = null
  })
  return checklistenWarmInFlight
}

/**
 * Startet den Checklisten-Prefetch verzögert (Idle-Zeit), damit Start und Auth nicht blockieren.
 */
export function scheduleChecklistenPrefetch(): void {
  if (typeof window === 'undefined') return
  const run = () => {
    void prefetchChecklistenWarmCache()
  }
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 12_000 })
  } else {
    window.setTimeout(run, 2_500)
  }
}

// ---------------------------------------------------------------------------
// Hintergrund: Optimierungen für Offline vorwärmen (Admin)
// ---------------------------------------------------------------------------

let optimierungenWarmInFlight: Promise<void> | null = null

export function prefetchOptimierungenWarmCache(): Promise<void> {
  if (optimierungenWarmInFlight !== null) return optimierungenWarmInFlight
  optimierungenWarmInFlight = (async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    await fetchAndCache<Optimierung[]>(
      '/api/optimierungen',
      cacheOptimierungen,
      undefined,
      { cache: 'no-store' }
    )
  })().finally(() => {
    optimierungenWarmInFlight = null
  })
  return optimierungenWarmInFlight
}

export function scheduleOptimierungenPrefetch(): void {
  if (typeof window === 'undefined') return
  const run = () => {
    void prefetchOptimierungenWarmCache()
  }
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 12_000 })
  } else {
    window.setTimeout(run, 2_500)
  }
}

// ---------------------------------------------------------------------------
// Read-Pfade (getCached*)
// ---------------------------------------------------------------------------

export async function getCachedVacations(): Promise<Vacation[]> {
  const rows = await offlineDb.vacations.toArray()
  return rows.map(stripMeta)
}

export async function getCachedEquipment(): Promise<EquipmentItem[]> {
  const rows = await offlineDb.equipment.toArray()
  return rows.map(stripMeta)
}

export async function getCachedAlternativeGroups(): Promise<AlternativeGroup[]> {
  const rows = await offlineDb.alternativeGroups.toArray()
  return rows.map(stripMeta) as AlternativeGroup[]
}

export async function getCachedCategories(): Promise<Category[]> {
  const rows = await offlineDb.categories.toArray()
  return rows.map(stripMeta)
}

export async function getCachedMainCategories(): Promise<MainCategory[]> {
  const rows = await offlineDb.mainCategories.toArray()
  return rows.map(stripMeta)
}

export async function getCachedTags(): Promise<Tag[]> {
  const rows = await offlineDb.tags.toArray()
  return rows.map(stripMeta)
}

export async function getCachedTagKategorien(): Promise<TagKategorie[]> {
  const rows = await offlineDb.tagKategorien.toArray()
  return rows.map(stripMeta).sort((a, b) => a.reihenfolge - b.reihenfolge)
}

export async function getCachedMitreisende(): Promise<Mitreisender[]> {
  const rows = await offlineDb.mitreisende.toArray()
  return rows.map(stripMeta)
}

export async function getCachedMitreisendenGruppen(): Promise<MitreisendenGruppe[]> {
  const rows = await offlineDb.mitreisendenGruppen.toArray()
  return rows
    .map(stripMeta)
    .sort((a, b) => a.sort_order - b.sort_order || compareText(a.name, b.name))
}

/** Mitreisende eines konkreten Urlaubs */
export async function getCachedVacationMitreisende(
  vacationId: string
): Promise<Mitreisender[]> {
  const rows = await offlineDb.vacationMitreisende
    .where('_vacationId')
    .equals(vacationId)
    .toArray()
  return rows.map((r) => {
    const stripped = stripMeta(r) as Mitreisender & { id_compound?: string }
    delete stripped.id_compound
    return stripped as Mitreisender
  })
}

export async function getCachedTransportVehicles(): Promise<TransportVehicle[]> {
  const rows = await offlineDb.transportVehicles.toArray()
  return rows.map(stripMeta)
}

export async function getCachedVacationTransportIds(
  vacationId: string
): Promise<string[]> {
  const row = await getCachedVacationTransports(vacationId)
  return row?.transportIds ?? []
}

export { cacheVacationTransports, getCachedVacationTransports }

export async function getCachedPackingItems(
  vacationId: string
): Promise<PackingItem[]> {
  const rows = await offlineDb.packingItems
    .where('_vacationId')
    .equals(vacationId)
    .toArray()
  const list = rows.map(stripMeta) as PackingItem[]
  return sortPackingItemsForDisplay(list)
}

/** Aus IndexedDB lesen: Checklisten (inkl. Kategorien & Einträgen) */
export async function getCachedChecklisten(): Promise<ChecklisteMitStruktur[]> {
  const rows = await offlineDb.checklisten.toArray()
  return rows
    .map(stripMeta)
    .sort((a, b) => a.reihenfolge - b.reihenfolge || a.titel.localeCompare(b.titel))
}

/** Aus IndexedDB lesen: Optimierungen (Admin-Backlog) */
export async function getCachedOptimierungen(): Promise<Optimierung[]> {
  const rows = await offlineDb.optimierungen.toArray()
  return rows
    .map(stripMeta)
    .sort((a, b) => a.reihenfolge - b.reihenfolge || compareText(a.titel, b.titel))
}

export async function getCachedFaelligkeiten(): Promise<Faelligkeit[]> {
  const rows = await offlineDb.faelligkeiten.toArray()
  return rows.map(stripMeta) as Faelligkeit[]
}

export async function getCachedVerbrauchMessungen(): Promise<VerbrauchMessung[]> {
  const rows = await offlineDb.verbrauchMessungen.toArray()
  return rows.map(stripMeta) as VerbrauchMessung[]
}

export async function getCachedVerbrauchMedien(): Promise<VerbrauchMedium[]> {
  const rows = await offlineDb.verbrauchMedien.toArray()
  return (rows.map(stripMeta) as VerbrauchMedium[]).sort(
    (a, b) => a.sort_order - b.sort_order || compareText(a.name, b.name)
  )
}

export async function getCachedFaelligkeitVorlagen(): Promise<FaelligkeitVorlage[]> {
  const rows = await offlineDb.faelligkeitVorlagen.toArray()
  return rows
    .map(stripMeta)
    .sort((a, b) => a.sort_order - b.sort_order || compareText(a.name, b.name))
}

/** Aus IndexedDB lesen: zuletzt bekannte GPS-Position */
export async function getCachedLastPosition(): Promise<{ lat: number; lng: number } | null> {
  const row = await offlineDb.lastPosition.get('last')
  if (!row) return null
  return { lat: row.lat, lng: row.lng }
}

export async function getCachedPackStatus(
  vacationId: string
): Promise<PackStatusData | null> {
  const row = await offlineDb.packStatus.get(vacationId)
  return row?.data ?? null
}

export async function getCachedCampingplaetze(): Promise<Campingplatz[]> {
  const rows = await offlineDb.campingplaetze.toArray()
  return rows.map((row) => normalizeCampingplatzForOfflineCache(stripMeta(row) as Campingplatz))
}

export async function getCachedCampingplatz(id: string): Promise<Campingplatz | null> {
  const row = await offlineDb.campingplaetze.get(id)
  return row
    ? normalizeCampingplatzForOfflineCache(stripMeta(row) as Campingplatz)
    : null
}

export async function getCachedRastplaetze(): Promise<Rastplatz[]> {
  const rows = await offlineDb.rastplaetze.toArray()
  return rows.map(stripMeta) as Rastplatz[]
}

export async function getCachedCampingplatzFotos(
  campingplatzId: string
): Promise<CampingplatzFoto[]> {
  const rows = await offlineDb.campingplaetzeFotos
    .where('campingplatz_id')
    .equals(campingplatzId)
    .toArray()
  return rows.map(stripMeta).sort((a, b) => a.sort_index - b.sort_index)
}

export async function getCachedRoute(
  userId: string,
  campingplatzId: string
): Promise<CampingplatzRouteCacheEntry | null> {
  const row = await offlineDb.routes.get(`${userId}|${campingplatzId}`)
  if (!row) return null
  // _cachedAt + zusammengesetzte id entfernen
  const { _cachedAt, id, ...rest } = row
  void _cachedAt
  void id
  return rest as CampingplatzRouteCacheEntry
}

export { getCachedSegmentRoute } from './offline-db'

export async function getCachedHomeLocation(): Promise<{
  heimat_adresse: string | null
  heimat_lat: number | null
  heimat_lng: number | null
} | null> {
  const row = await offlineDb.homeLocation.get('me')
  if (!row) return null
  return {
    heimat_adresse: row.heimat_adresse,
    heimat_lat: row.heimat_lat,
    heimat_lng: row.heimat_lng,
  }
}

export async function getCachedAuthUser(): Promise<{
  id: string
  email: string
  role: UserRole
  mitreisender_id: string | null
  personentyp?: 'erwachsen' | 'kind' | null
  gruppe_id?: string | null
  permissions: string[]
  must_change_password?: boolean
  module?: Modul[]
} | null> {
  const row = await offlineDb.authUser.get('me')
  if (!row) return null
  return {
    id: row.user_id,
    email: row.email,
    // Cache aus 1.x enthält noch Altwerte ('system_admin' …); Unbekanntes = Gast (keine Rechte)
    role: normalizeUserRole(row.role) ?? GUEST_ROLE,
    mitreisender_id: row.mitreisender_id,
    personentyp: row.personentyp ?? null,
    gruppe_id: row.gruppe_id ?? null,
    permissions: row.permissions,
    must_change_password: row.must_change_password,
    module: row.module?.filter(istModul),
  }
}

function stripMeta<T extends object>(row: T): Omit<T, '_cachedAt' | '_updatedAt' | '_vacationId'> {
  const { _cachedAt, _updatedAt, _vacationId, ...rest } = row as T &
    { _cachedAt?: unknown; _updatedAt?: unknown; _vacationId?: unknown }
  return rest as Omit<T, '_cachedAt' | '_updatedAt' | '_vacationId'>
}

/** Cache-Funktionen für jede Entität */
export const cacheFns = {
  vacations: cacheVacations,
  equipment: cacheEquipment,
  alternativeGroups: cacheAlternativeGroups,
  categories: cacheCategories,
  mainCategories: cacheMainCategories,
  tags: cacheTags,
  tagKategorien: cacheTagKategorien,
  mitreisende: cacheMitreisende,
  vacationMitreisende: cacheVacationMitreisende,
  transportVehicles: cacheTransportVehicles,
  vacationTransports: cacheVacationTransports,
  packingItems: cachePackingItems,
  checklisten: cacheChecklisten,
  optimierungen: cacheOptimierungen,
  lastPosition: cacheLastPosition,
  packStatus: cachePackStatus,
  campingplaetze: cacheCampingplaetze,
  campingplatz: cacheCampingplatz,
  campingplatzFotos: cacheCampingplatzFotos,
  route: cacheRoute,
  segmentRoute: cacheSegmentRoute,
  homeLocation: cacheHomeLocation,
  authUser: cacheAuthUser,
}

// ---------------------------------------------------------------------------
// Sync-Queue (Outbox)
// ---------------------------------------------------------------------------

export type SyncAction = 'put' | 'delete' | 'post' | 'patch'

/** Sync-Queue: Eintrag hinzufügen (bei Offline-Mutation) */
export async function enqueueSync(
  table: string,
  action: SyncAction,
  key: string,
  payload?: unknown,
  context?: Record<string, string>
): Promise<number> {
  const id = await offlineDb.syncQueue.add({
    table,
    action,
    key,
    payload,
    context,
    timestamp: Date.now(),
    attempts: 0,
  })
  notifyOutboxChanged()
  // Dexie liefert bei auto-incrementing Tabellen die generierte ID; Typ ist `number | undefined`.
  return typeof id === 'number' ? id : Number(id ?? 0)
}

function isFailedEntry(e: SyncQueueEntry): boolean {
  return e.status === 'failed'
}

/** Anzahl ausstehender Sync-Einträge (ohne vom Server abgelehnte) */
export async function getSyncQueueCount(): Promise<number> {
  return await offlineDb.syncQueue.filter((e) => !isFailedEntry(e)).count()
}

/** Ausstehende und abgelehnte Einträge getrennt zählen (für den Offline-Banner) */
export async function getSyncQueueStats(): Promise<{ pending: number; failed: number }> {
  const all = await offlineDb.syncQueue.toArray()
  const failed = all.filter(isFailedEntry).length
  return { pending: all.length - failed, failed }
}

/** Liefert alle Einträge in zeitlicher Reihenfolge (für UI) */
export async function getSyncQueueEntries(): Promise<SyncQueueEntry[]> {
  return await offlineDb.syncQueue.orderBy('timestamp').toArray()
}

/** Einzelnen Eintrag entfernen (UI: "Verwerfen") */
export async function deleteSyncQueueEntry(id: number): Promise<void> {
  await offlineDb.syncQueue.delete(id)
  notifyOutboxChanged()
}

/** Abgelehnten Eintrag wieder freigeben (UI: "Erneut senden") – danach `processSyncQueue()` */
export async function retrySyncQueueEntry(id: number): Promise<void> {
  await offlineDb.syncQueue.update(id, {
    status: 'pending',
    attempts: 0,
    lastError: undefined,
    httpStatus: undefined,
    failedAt: undefined,
  })
  notifyOutboxChanged()
}

/** Nach erfolgreicher Outbox-Sync: Hauptseite kann Packliste ohne veralteten SW-GET-Cache laden. */
export const OUTBOX_SYNCED_EVENT_NAME = 'camping:outbox-synced' as const

/** Outbox-Inhalt hat sich geändert (Eintrag hinzugefügt/entfernt) → UI-Zähler aktualisieren. */
export const OUTBOX_CHANGED_EVENT_NAME = 'camping:outbox-changed' as const

/** Ausrüstungs-Stammdaten haben sich geändert (z. B. Löschen auf /ausruestung). */
export const EQUIPMENT_CHANGED_EVENT_NAME = 'camping:equipment-changed' as const

function notifyOutboxChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(OUTBOX_CHANGED_EVENT_NAME))
}

export function notifyEquipmentChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(EQUIPMENT_CHANGED_EVENT_NAME))
}

/**
 * Sync-Queue abarbeiten (bei Reconnect / manuell). Bricht bei einem Netzwerkfehler ab,
 * damit nachfolgende Einträge nicht in falscher Reihenfolge ankommen. Beim nächsten
 * Online-Event wird erneut versucht.
 *
 * Lehnt der Server einen Eintrag ab (4xx), wird er als 'failed' markiert statt still
 * gelöscht – der Nutzer sieht ihn im Offline-Banner und kann ihn erneut senden oder
 * verwerfen. Abgelehnte Einträge blockieren die übrigen nicht.
 * Bei 401 (Sitzung abgelaufen) wird abgebrochen und nichts verworfen.
 *
 * Parallel mehrfache Aufrufe erhalten dasselbe Promise (Mutex), damit keine doppelten
 * Requests dieselben Outbox-Einträge gleichzeitig verarbeiten.
 */
let processSyncQueueInFlight: Promise<{
  ok: number
  failed: number
  remaining: number
}> | null = null

export async function processSyncQueue(): Promise<{
  ok: number
  failed: number
  remaining: number
}> {
  if (processSyncQueueInFlight !== null) {
    return processSyncQueueInFlight
  }
  processSyncQueueInFlight = (async () => {
    try {
      const entries = (await offlineDb.syncQueue.orderBy('timestamp').toArray()).filter(
        (e) => !isFailedEntry(e)
      )
      let ok = 0
      let failed = 0

      for (const e of entries) {
        try {
          const result = await sendQueueEntry(e)
          if (result === 'ok') {
            if (e.id != null) await offlineDb.syncQueue.delete(e.id)
            ok++
          } else if (typeof result === 'object') {
            // Vom Server abgelehnt: sichtbar machen statt still verwerfen
            failed++
            if (e.id != null) {
              await offlineDb.syncQueue.update(e.id, {
                status: 'failed',
                attempts: (e.attempts ?? 0) + 1,
                httpStatus: result.status,
                lastError: result.message,
                failedAt: Date.now(),
              })
            }
          } else if (result === 'auth') {
            failed++
            await offlineDb.syncQueue.update(e.id!, {
              attempts: (e.attempts ?? 0) + 1,
              lastError: 'Nicht angemeldet – wird nach dem Anmelden gesendet',
            })
            break
          } else if (result === 'team') {
            // Team gewechselt (#405): Outbox unverändert stehen lassen, nichts weiter senden
            failed++
            break
          } else {
            failed++
            // Bei Netzwerkfehler abbrechen, damit Reihenfolge erhalten bleibt
            await offlineDb.syncQueue.update(e.id!, {
              attempts: (e.attempts ?? 0) + 1,
              lastError: 'network',
            })
            break
          }
        } catch (err) {
          failed++
          await offlineDb.syncQueue.update(e.id!, {
            attempts: (e.attempts ?? 0) + 1,
            lastError: err instanceof Error ? err.message : String(err),
          })
          break
        }
      }

      const remaining = await getSyncQueueCount()
      if (ok > 0 || failed > 0) notifyOutboxChanged()
      return { ok, failed, remaining }
    } finally {
      processSyncQueueInFlight = null
    }
  })()
  return processSyncQueueInFlight
}

type SendResult = 'ok' | 'retry' | 'auth' | 'team' | { status: number; message: string }

/**
 * Mappt einen Sync-Queue-Eintrag auf einen konkreten API-Aufruf.
 * Rückgabe:
 *  - `'ok'`     → Server hat akzeptiert, Eintrag aus Queue entfernen.
 *  - `{status, message}` → Server hat abgelehnt (4xx), Eintrag als 'failed' markieren.
 *  - `'auth'`   → 401, Sitzung abgelaufen: abbrechen, Eintrag behalten.
 *  - `'team'`   → 409 `team_gewechselt` (#405): abbrechen, Eintrag bleibt beim alten Team.
 *  - `'retry'`  → Netzwerkproblem / 5xx, Eintrag bleibt für nächsten Reconnect.
 */
async function sendQueueEntry(e: SyncQueueEntry): Promise<SendResult> {
  const route = resolveRoute(e)
  if (!route) {
    console.warn('SyncQueue: kein Routen-Mapping für', e.table, e.action, e.key)
    return { status: 0, message: 'Unbekannte Änderungsart – kann nicht gesendet werden' }
  }
  const { method, url, body } = route
  try {
    const res = await fetch(url, {
      method,
      cache: 'no-store',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    if (res.ok) return 'ok'
    if (res.status === 401) return 'auth'
    // Server löst ein anderes Team auf (#405): Eintrag gehört zum alten Team – stehen lassen, nicht
    // als abgelehnt markieren; der Team-Schutz lädt neu und schaltet die Offline-Daten um
    if (await istTeamGewechselt(res)) return 'team'
    if (res.status >= 400 && res.status < 500) {
      console.warn('SyncQueue: Server lehnt Eintrag ab', e.table, e.action, e.key, res.status)
      return { status: res.status, message: await readErrorMessage(res) }
    }
    return 'retry'
  } catch {
    return 'retry'
  }
}

/** Fehlermeldung aus der API-Antwort (`{ error }`), sonst eine Standardmeldung je Status */
async function readErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown }
    if (typeof body?.error === 'string' && body.error.trim()) return body.error.trim().slice(0, 300)
  } catch {
    /* kein JSON */
  }
  if (res.status === 403) return 'Das darfst du in diesem Team nicht.'
  if (res.status === 404) return 'Eintrag existiert nicht mehr'
  if (res.status === 409) return 'Konflikt mit einer anderen Änderung'
  return `Vom Server abgelehnt (${res.status})`
}

interface ResolvedRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  url: string
  body?: unknown
}

/** Statisches Routing-Tabelle für Outbox-Einträge. */
function resolveRoute(e: SyncQueueEntry): ResolvedRoute | null {
  const ctx = e.context ?? {}
  switch (e.table) {
    case 'packing-items': {
      // key = packingItemId; payload = vollständiges Update-Objekt
      if (e.action === 'patch' || e.action === 'put') {
        return {
          method: 'PUT',
          url: '/api/packing-items',
          body: { id: e.key, ...(e.payload as object) },
        }
      }
      if (e.action === 'post') {
        return { method: 'POST', url: '/api/packing-items', body: e.payload }
      }
      if (e.action === 'delete') {
        return { method: 'DELETE', url: `/api/packing-items?id=${encodeURIComponent(e.key)}` }
      }
      return null
    }
    case 'packing-items-toggle-mitreisender': {
      return { method: 'PUT', url: '/api/packing-items/toggle-mitreisender', body: e.payload }
    }
    case 'packing-items-toggle-mitreisender-batch': {
      return {
        method: 'PUT',
        url: '/api/packing-items/toggle-mitreisender-batch',
        body: e.payload,
      }
    }
    case 'packing-items-toggle-gruppe': {
      return { method: 'PUT', url: '/api/packing-items/toggle-gruppe', body: e.payload }
    }
    case 'packing-items-pauschal-gruppen': {
      return { method: 'PUT', url: '/api/packing-items/pauschal-gruppen', body: e.payload }
    }
    case 'packing-items-set-mitreisender-anzahl': {
      return {
        method: 'PUT',
        url: '/api/packing-items/set-mitreisender-anzahl',
        body: e.payload,
      }
    }
    case 'packing-items-confirm-vorgemerkt': {
      return {
        method: 'POST',
        url: '/api/packing-items/confirm-vorgemerkt',
        body: e.payload,
      }
    }
    case 'packing-items-batch': {
      return { method: 'POST', url: '/api/packing-items/batch', body: e.payload }
    }
    case 'packing-items-batch-update': {
      return { method: 'PATCH', url: '/api/packing-items/batch-update', body: e.payload }
    }
    case 'packing-items-batch-delete': {
      return { method: 'POST', url: '/api/packing-items/batch-delete', body: e.payload }
    }
    case 'packing-items-pauschal-gruppen-batch': {
      return { method: 'POST', url: '/api/packing-items/pauschal-gruppen/batch', body: e.payload }
    }
    case 'packing-items-batch-set-mitreisender-anzahl': {
      return {
        method: 'POST',
        url: '/api/packing-items/batch-set-mitreisender-anzahl',
        body: e.payload,
      }
    }
    case 'packing-items-batch-remove-mitreisender': {
      return {
        method: 'POST',
        url: '/api/packing-items/batch-remove-mitreisender',
        body: e.payload,
      }
    }
    case 'checklisten-eintrag-erledigt': {
      // key = `${checklistId}|${eintragId}`, payload = { erledigt }
      const checklistId = ctx.checklistId
      const eintragId = ctx.eintragId
      if (!checklistId || !eintragId) return null
      return {
        method: 'PATCH',
        url: `/api/checklisten/${encodeURIComponent(checklistId)}/eintraege/${encodeURIComponent(eintragId)}`,
        body: e.payload,
      }
    }
    case 'optimierungen': {
      if (e.action === 'post') {
        return { method: 'POST', url: '/api/optimierungen', body: e.payload }
      }
      if (e.action === 'put' || e.action === 'patch') {
        return {
          method: 'PUT',
          url: `/api/optimierungen/${encodeURIComponent(e.key)}`,
          body: e.payload,
        }
      }
      if (e.action === 'delete') {
        return {
          method: 'DELETE',
          url: `/api/optimierungen/${encodeURIComponent(e.key)}`,
        }
      }
      return null
    }
    case 'pack-status-entry-weight': {
      return {
        method: 'PATCH',
        url: '/api/pack-status/entry-weight',
        body: e.payload,
      }
    }
    case 'equipment-items': {
      if (e.action === 'post') {
        return { method: 'POST', url: '/api/equipment-items', body: e.payload }
      }
      if (e.action === 'put' || e.action === 'patch') {
        return { method: 'PUT', url: '/api/equipment-items', body: e.payload }
      }
      if (e.action === 'delete') {
        return {
          method: 'DELETE',
          url: `/api/equipment-items?id=${encodeURIComponent(e.key)}`,
        }
      }
      return null
    }
    case 'equipment-items-batch-update': {
      return { method: 'PATCH', url: '/api/equipment-items/batch-update', body: e.payload }
    }
    case 'equipment-items-batch-delete': {
      return { method: 'POST', url: '/api/equipment-items/batch-delete', body: e.payload }
    }
    case 'equipment-items-batch-restore': {
      return { method: 'POST', url: '/api/equipment-items/batch-restore', body: e.payload }
    }
    case 'equipment-items-replace': {
      return { method: 'POST', url: '/api/equipment-items/replace', body: e.payload }
    }
    case 'vacation-transports': {
      if (e.action === 'put') {
        return {
          method: 'PUT',
          url: '/api/vacations/transports',
          body: e.payload,
        }
      }
      return null
    }
    default:
      return null
  }
}
