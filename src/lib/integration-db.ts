import type { D1Database } from '@cloudflare/workers-types'

export type IntegrationTokenPurpose = 'api' | 'calendar'

export type IntegrationTokenRow = {
  id: string
  name: string
  token_hash: string
  token_prefix: string
  purpose: IntegrationTokenPurpose
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
  /** Team, dessen Daten der Token liest (#403) */
  mandant_id: string
}

export const CALENDAR_TOKEN_NAME = 'Urlaubs-Kalender'

function normalizeTokenPurpose(raw: unknown): IntegrationTokenPurpose {
  return raw === 'calendar' ? 'calendar' : 'api'
}

export type IntegrationWebhookRow = {
  id: string
  name: string
  url: string
  signing_secret: string
  enabled_events: string
  enabled: number
  created_at: string
}

export type IntegrationVacationStateRow = {
  vacation_id: string
  percent: number
  complete: number
  phase: string
  last_progress_event_percent: number | null
  departure_approaching_sent: number
  departure_day_sent: number
  trip_started_sent: number
  trip_ended_sent: number
  /** Denormalisiert: zählbare Pack-Slots (für günstige Toggle-Deltas). */
  packed: number | null
  total: number | null
  updated_at: string
}

export const ALL_INTEGRATION_EVENT_TYPES = [
  'de.camping-packliste.packing.progress_changed',
  'de.camping-packliste.packing.complete',
  'de.camping-packliste.packing.incomplete',
  'de.camping-packliste.trip.departure_approaching',
  'de.camping-packliste.trip.departure_day',
  'de.camping-packliste.trip.started',
  'de.camping-packliste.trip.ended',
  'de.camping-packliste.wartung.reminder',
  'de.camping-packliste.wartung.due',
  'de.camping-packliste.integration.test',
] as const

export type IntegrationEventType = (typeof ALL_INTEGRATION_EVENT_TYPES)[number]

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function randomTokenSuffix(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export async function createIntegrationToken(
  db: D1Database,
  mandantId: string,
  name: string,
  purpose: IntegrationTokenPurpose = 'api'
): Promise<{ id: string; token: string; prefix: string } | null> {
  const id = crypto.randomUUID()
  const suffix = randomTokenSuffix()
  const token = `cpl_${suffix}`
  const prefix = token.slice(0, 12)
  const token_hash = await sha256Hex(token)
  try {
    await db
      .prepare(
        `INSERT INTO integration_tokens (id, name, token_hash, token_prefix, purpose, mandant_id)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(id, name.trim(), token_hash, prefix, purpose, mandantId)
      .run()
    return { id, token, prefix }
  } catch (e) {
    console.error('createIntegrationToken failed:', e)
    return null
  }
}

export async function listIntegrationTokens(
  db: D1Database,
  mandantId: string
): Promise<
  Array<{
    id: string
    name: string
    token_prefix: string
    created_at: string
    last_used_at: string | null
    revoked_at: string | null
  }>
> {
  /** Kalender-Token nicht in der manuellen Token-Liste. */
  const result = await db
    .prepare(
      `SELECT id, name, token_prefix, created_at, last_used_at, revoked_at
       FROM integration_tokens
       WHERE COALESCE(purpose, 'api') = 'api' AND mandant_id = ?
       ORDER BY created_at DESC`
    )
    .bind(mandantId)
    .all<{
      id: string
      name: string
      token_prefix: string
      created_at: string
      last_used_at: string | null
      revoked_at: string | null
    }>()
  return result.results ?? []
}

export async function revokeIntegrationToken(
  db: D1Database,
  mandantId: string,
  id: string,
  options?: { allowCalendar?: boolean }
): Promise<boolean> {
  const purposeFilter = options?.allowCalendar
    ? ''
    : ` AND COALESCE(purpose, 'api') = 'api'`
  const r = await db
    .prepare(
      `UPDATE integration_tokens SET revoked_at = datetime('now')
       WHERE id = ? AND mandant_id = ? AND revoked_at IS NULL${purposeFilter}`
    )
    .bind(id, mandantId)
    .run()
  return (r.meta.changes ?? 0) > 0
}

/**
 * Token über alle Teams anhand des Hashs suchen – der Token selbst bestimmt das Team
 * (`mandant_id` der Zeile), dessen Daten er lesen darf (#403).
 */
/** Token mit Status und wirksamen Modulen seines Teams (für die Prüfung in `requireIntegrationAuth`) */
export type IntegrationTokenMitTeam = IntegrationTokenRow & {
  mandant_status: string
  mandant_module: string[]
}

export async function findIntegrationTokenByBearer(
  db: D1Database,
  bearerToken: string
): Promise<IntegrationTokenMitTeam | null> {
  const hash = await sha256Hex(bearerToken)
  // Teamstatus und Module in derselben Abfrage (Free Tier: eine D1-Abfrage für die Prüfung)
  const row = await db
    .prepare(
      `SELECT t.id, t.name, t.token_hash, t.token_prefix, t.purpose, t.created_at, t.last_used_at, t.revoked_at,
              t.mandant_id, m.status AS mandant_status,
              (SELECT group_concat(mo.modul) FROM mandant_module mo
                WHERE mo.mandant_id = t.mandant_id AND mo.aktiv = 1 AND mo.gesperrt = 0) AS mandant_module
       FROM integration_tokens t
       JOIN mandanten m ON m.id = t.mandant_id
       WHERE t.token_hash = ? AND t.revoked_at IS NULL LIMIT 1`
    )
    .bind(hash)
    .first<
      Omit<IntegrationTokenMitTeam, 'mandant_module'> & { purpose?: string | null; mandant_module: string | null }
    >()
  if (!row) return null
  await db
    .prepare(`UPDATE integration_tokens SET last_used_at = datetime('now') WHERE id = ? AND mandant_id = ?`)
    .bind(row.id, row.mandant_id)
    .run()
  return {
    ...row,
    purpose: normalizeTokenPurpose(row.purpose),
    mandant_module: row.mandant_module ? row.mandant_module.split(',') : [],
  }
}

type CalendarTokenState = {
  token_id: string
  token_value: string
  revoked_at: string | null
}

async function readCalendarTokenState(db: D1Database, mandantId: string): Promise<CalendarTokenState | null> {
  try {
    const row = await db
      .prepare(
        `SELECT c.token_id, c.token_value, t.revoked_at
         FROM integration_calendar_token c
         LEFT JOIN integration_tokens t ON t.id = c.token_id AND t.mandant_id = c.mandant_id
         WHERE c.mandant_id = ?`
      )
      .bind(mandantId)
      .first<CalendarTokenState>()
    return row ?? null
  } catch (e) {
    console.warn('readCalendarTokenState failed:', e)
    return null
  }
}

async function upsertCalendarTokenValue(
  db: D1Database,
  mandantId: string,
  tokenId: string,
  tokenValue: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO integration_calendar_token (mandant_id, token_id, token_value, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(mandant_id) DO UPDATE SET
         token_id = excluded.token_id,
         token_value = excluded.token_value,
         updated_at = excluded.updated_at`
    )
    .bind(mandantId, tokenId, tokenValue)
    .run()
}

/** Stellt sicher, dass das Team einen aktiven Kalender-Token hat; Klartext für Abo-URLs. */
export async function ensureCalendarIntegrationToken(
  db: D1Database,
  mandantId: string
): Promise<{ token: string; tokenId: string; created: boolean } | null> {
  const existing = await readCalendarTokenState(db, mandantId)
  if (existing?.token_value && !existing.revoked_at) {
    return { token: existing.token_value, tokenId: existing.token_id, created: false }
  }

  const created = await createIntegrationToken(db, mandantId, CALENDAR_TOKEN_NAME, 'calendar')
  if (!created) return null
  try {
    await upsertCalendarTokenValue(db, mandantId, created.id, created.token)
  } catch (e) {
    console.error('ensureCalendarIntegrationToken store failed:', e)
    await revokeIntegrationToken(db, mandantId, created.id, { allowCalendar: true })
    return null
  }
  return { token: created.token, tokenId: created.id, created: true }
}

/** Alten Kalender-Token widerrufen und neuen erzeugen (bricht bestehende Abos). */
export async function rotateCalendarIntegrationToken(
  db: D1Database,
  mandantId: string
): Promise<{ token: string; tokenId: string } | null> {
  const existing = await readCalendarTokenState(db, mandantId)
  if (existing?.token_id) {
    await revokeIntegrationToken(db, mandantId, existing.token_id, { allowCalendar: true })
  }
  const created = await createIntegrationToken(db, mandantId, CALENDAR_TOKEN_NAME, 'calendar')
  if (!created) return null
  try {
    await upsertCalendarTokenValue(db, mandantId, created.id, created.token)
  } catch (e) {
    console.error('rotateCalendarIntegrationToken store failed:', e)
    await revokeIntegrationToken(db, mandantId, created.id, { allowCalendar: true })
    return null
  }
  return { token: created.token, tokenId: created.id }
}

export function parseEnabledEvents(raw: string): IntegrationEventType[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return [...ALL_INTEGRATION_EVENT_TYPES]
    return parsed.filter((e): e is IntegrationEventType =>
      (ALL_INTEGRATION_EVENT_TYPES as readonly string[]).includes(String(e))
    )
  } catch {
    return [...ALL_INTEGRATION_EVENT_TYPES]
  }
}

export async function createIntegrationWebhook(
  db: D1Database,
  mandantId: string,
  input: { name: string; url: string; signing_secret: string; enabled_events?: IntegrationEventType[] }
): Promise<{ id: string; signing_secret: string } | null> {
  const id = crypto.randomUUID()
  const events = JSON.stringify(input.enabled_events ?? [...ALL_INTEGRATION_EVENT_TYPES])
  try {
    await db
      .prepare(
        `INSERT INTO integration_webhooks (id, name, url, signing_secret, enabled_events, enabled, mandant_id)
         VALUES (?, ?, ?, ?, ?, 1, ?)`
      )
      .bind(id, input.name.trim(), input.url.trim(), input.signing_secret, events, mandantId)
      .run()
    return { id, signing_secret: input.signing_secret }
  } catch (e) {
    console.error('createIntegrationWebhook failed:', e)
    return null
  }
}

export type IntegrationWebhookPublic = {
  id: string
  name: string
  url: string
  enabled_events: IntegrationEventType[]
  enabled: boolean
  created_at: string
}

export async function listIntegrationWebhooks(
  db: D1Database,
  mandantId: string
): Promise<IntegrationWebhookPublic[]> {
  const result = await db
    .prepare(
      `SELECT id, name, url, enabled_events, enabled, created_at FROM integration_webhooks
       WHERE mandant_id = ? ORDER BY created_at DESC`
    )
    .bind(mandantId)
    .all<Omit<IntegrationWebhookPublic, 'enabled_events' | 'enabled'> & { enabled_events: string; enabled: number }>()
  return (result.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    enabled_events: parseEnabledEvents(r.enabled_events),
    enabled: !!r.enabled,
    created_at: r.created_at,
  }))
}

/** Aktive Webhooks des Teams – Ereignisse eines Teams gehen nur an dessen Webhooks (#403) */
export async function getEnabledIntegrationWebhooks(
  db: D1Database,
  mandantId: string
): Promise<Array<IntegrationWebhookRow & { parsed_events: IntegrationEventType[] }>> {
  const result = await db
    .prepare(`SELECT * FROM integration_webhooks WHERE enabled = 1 AND mandant_id = ?`)
    .bind(mandantId)
    .all<IntegrationWebhookRow>()
  return (result.results ?? []).map((row) => ({
    ...row,
    parsed_events: parseEnabledEvents(row.enabled_events),
  }))
}

export async function deleteIntegrationWebhook(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  const r = await db
    .prepare(`DELETE FROM integration_webhooks WHERE id = ? AND mandant_id = ?`)
    .bind(id, mandantId)
    .run()
  return (r.meta.changes ?? 0) > 0
}

export async function updateIntegrationWebhook(
  db: D1Database,
  mandantId: string,
  id: string,
  updates: { name?: string; url?: string; enabled?: boolean; enabled_events?: IntegrationEventType[] }
): Promise<boolean> {
  const sets: string[] = []
  const binds: unknown[] = []
  if (updates.name !== undefined) {
    sets.push('name = ?')
    binds.push(updates.name.trim())
  }
  if (updates.url !== undefined) {
    sets.push('url = ?')
    binds.push(updates.url.trim())
  }
  if (updates.enabled !== undefined) {
    sets.push('enabled = ?')
    binds.push(updates.enabled ? 1 : 0)
  }
  if (updates.enabled_events !== undefined) {
    sets.push('enabled_events = ?')
    binds.push(JSON.stringify(updates.enabled_events))
  }
  if (sets.length === 0) return false
  binds.push(id, mandantId)
  const r = await db
    .prepare(`UPDATE integration_webhooks SET ${sets.join(', ')} WHERE id = ? AND mandant_id = ?`)
    .bind(...binds)
    .run()
  return (r.meta.changes ?? 0) > 0
}

export async function getIntegrationVacationState(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<IntegrationVacationStateRow | null> {
  const row = await db
    .prepare(`SELECT * FROM integration_vacation_state WHERE vacation_id = ? AND mandant_id = ?`)
    .bind(vacationId, mandantId)
    .first<IntegrationVacationStateRow & { packed?: number | null; total?: number | null }>()
  if (!row) return null
  return {
    ...row,
    packed: row.packed ?? null,
    total: row.total ?? null,
  }
}

/** Zustand anlegen/aktualisieren; das Team erbt die Zeile vom Urlaub (fremder Urlaub: nichts) */
export async function upsertIntegrationVacationState(
  db: D1Database,
  mandantId: string,
  state: Omit<IntegrationVacationStateRow, 'updated_at'>
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO integration_vacation_state (
        vacation_id, percent, complete, phase, last_progress_event_percent,
        departure_approaching_sent, departure_day_sent, trip_started_sent, trip_ended_sent,
        packed, total, updated_at, mandant_id
      )
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, datetime('now'), u.mandant_id
      FROM urlaube u WHERE u.id = ?1 AND u.mandant_id = ?12
      ON CONFLICT(vacation_id) DO UPDATE SET
        mandant_id = excluded.mandant_id,
        percent = excluded.percent,
        complete = excluded.complete,
        phase = excluded.phase,
        last_progress_event_percent = excluded.last_progress_event_percent,
        departure_approaching_sent = excluded.departure_approaching_sent,
        departure_day_sent = excluded.departure_day_sent,
        trip_started_sent = excluded.trip_started_sent,
        trip_ended_sent = excluded.trip_ended_sent,
        packed = excluded.packed,
        total = excluded.total,
        updated_at = datetime('now')`
    )
    .bind(
      state.vacation_id,
      state.percent,
      state.complete,
      state.phase,
      state.last_progress_event_percent,
      state.departure_approaching_sent,
      state.departure_day_sent,
      state.trip_started_sent,
      state.trip_ended_sent,
      state.packed,
      state.total,
      mandantId
    )
    .run()
}

/**
 * Atomarer Pack-Zähler-Delta (ohne Full-Scan der Packliste).
 * Gibt den neuen Zustand zurück, oder null wenn keine Zeile / kein total gesetzt.
 */
export async function applyIntegrationPackingDelta(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  packedDelta: number
): Promise<IntegrationVacationStateRow | null> {
  if (packedDelta === 0) {
    return getIntegrationVacationState(db, mandantId, vacationId)
  }

  const result = await db
    .prepare(
      `UPDATE integration_vacation_state
       SET
         packed = MAX(0, MIN(total, COALESCE(packed, 0) + ?)),
         percent = CASE
           WHEN total IS NULL OR total <= 0 THEN 0
           ELSE CAST(ROUND(100.0 * MAX(0, MIN(total, COALESCE(packed, 0) + ?)) / total) AS INTEGER)
         END,
         complete = CASE
           WHEN total IS NULL OR total <= 0 THEN 0
           WHEN MAX(0, MIN(total, COALESCE(packed, 0) + ?)) >= total THEN 1
           ELSE 0
         END,
         updated_at = datetime('now')
       WHERE vacation_id = ? AND mandant_id = ? AND total IS NOT NULL AND total > 0
       RETURNING *`
    )
    .bind(packedDelta, packedDelta, packedDelta, vacationId, mandantId)
    .first<IntegrationVacationStateRow>()

  return result ?? null
}

export async function logWebhookDelivery(
  db: D1Database,
  mandantId: string,
  entry: {
    id: string
    webhook_id: string
    event_type: string
    event_id: string
    vacation_id: string | null
    http_status: number | null
    success: boolean
    error_message: string | null
  }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO integration_webhook_deliveries
       (id, webhook_id, event_type, event_id, vacation_id, http_status, success, error_message, mandant_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      entry.id,
      entry.webhook_id,
      entry.event_type,
      entry.event_id,
      entry.vacation_id,
      entry.http_status,
      entry.success ? 1 : 0,
      entry.error_message,
      mandantId
    )
    .run()
}

export function generateWebhookSecret(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}
