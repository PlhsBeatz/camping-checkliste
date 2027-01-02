/**
 * D1 CRUD für Wartung: Fälligkeiten, Historie und Vorlagen.
 *
 * Mandantenfähig (#403): Funktionen für Routen bekommen das aktive Team (`mandantId`) und filtern
 * jede Abfrage danach; fremde IDs verhalten sich wie unbekannte. Die Cron-Funktionen
 * (`…DueForPush`, `…DueForWebhook`) laufen über alle Teams und liefern `mandant_id` je Zeile mit.
 */
import type { D1Database } from '@cloudflare/workers-types'
import {
  computeAmpelStatus,
  computePersistedFaelligkeitFields,
  type FaelligkeitAmpelStatus,
  type FaelligkeitEreignisTyp,
  type FaelligkeitIntervallEinheit,
  type FaelligkeitIntervallRhythmus,
  type FaelligkeitKategorie,
  type FaelligkeitTyp,
  normalizeFaelligkeitTyp,
  normalizeIntervallRhythmus,
} from '@/lib/faelligkeit-status'
import { addCalendarDays, normalizeCalendarDate, todayInAppTimezone } from '@/lib/app-timezone'
import { faelligkeitToHistorieInitial } from '@/lib/faelligkeit-historie-utils'
import { TRANSPORT_NAME_SQL } from './transport-name'

export type {
  FaelligkeitAmpelStatus,
  FaelligkeitEreignisTyp,
  FaelligkeitIntervallEinheit,
  FaelligkeitIntervallRhythmus,
  FaelligkeitKategorie,
  FaelligkeitTyp,
} from '@/lib/faelligkeit-status'

export interface Faelligkeit {
  id: string
  name: string
  kategorie: FaelligkeitKategorie
  typ: FaelligkeitTyp
  equipment_id: string | null
  transport_id: string | null
  bezug_datum: string | null
  gueltig_bis: string | null
  letzte_erledigung_am: string | null
  initial_erledigung_am: string | null
  naechste_faelligkeit: string | null
  intervall_einheit: FaelligkeitIntervallEinheit | null
  intervall_wert: number | null
  intervall_rhythmus: FaelligkeitIntervallRhythmus
  warnung_tage_vorher: number
  sicherheitsrelevant: boolean
  quittierung_erforderlich: boolean
  push_reminder_sent: boolean
  push_due_sent: boolean
  notizen: string | null
  is_archived: boolean
  created_at: string
  updated_at: string
  equipment_was?: string | null
  transport_name?: string | null
  ampel_status?: FaelligkeitAmpelStatus
  /** „Später erinnern“: bis zu diesem Tag keine Meldung (aus `attention_snooze`) */
  erinnern_ab?: string | null
  /** Team der Fälligkeit – nur in den Cron-Listen über alle Teams gesetzt */
  mandant_id?: string
}

export interface FaelligkeitHistorie {
  id: string
  faelligkeit_id: string
  ereignis_typ: FaelligkeitEreignisTyp
  datum: string
  user_id: string | null
  notiz: string | null
  created_at: string
  user_name?: string | null
}

export interface FaelligkeitHistorieInitial {
  angelegt_am: string
  typ: FaelligkeitTyp
  bezug_datum: string | null
  gueltig_bis: string | null
  initial_erledigung_am: string | null
  naechste_faelligkeit: string | null
  intervall_einheit: FaelligkeitIntervallEinheit | null
  intervall_wert: number | null
  notizen: string | null
}

export interface FaelligkeitHistorieView {
  initial: FaelligkeitHistorieInitial
  entries: FaelligkeitHistorie[]
}

export interface FaelligkeitDashboard {
  ueberfaellig: Faelligkeit[]
  bald_faellig: Faelligkeit[]
  ok: Faelligkeit[]
  nur_info: Faelligkeit[]
}

export interface ZuletztErledigt {
  id: string
  faelligkeit_id: string
  name: string
  datum: string
}

/** Antwort von `/api/faelligkeiten/dashboard`: Termine und was die Seite daneben zeigt */
export interface WartungUebersicht extends FaelligkeitDashboard {
  zuletzt: ZuletztErledigt[]
  /** Ausgeblendete Vorschläge („Habt ihr daran schon gedacht?“), siehe `vorschlagSchluessel` */
  ausgeblendet: string[]
}

const FAELLIGKEIT_SPALTEN = `
  SELECT f.id, f.mandant_id, f.name, f.kategorie, f.typ,
         f.equipment_id, f.transport_id,
         f.bezug_datum, f.gueltig_bis, f.letzte_erledigung_am, f.initial_erledigung_am, f.naechste_faelligkeit,
         f.intervall_einheit, f.intervall_wert, f.intervall_rhythmus, f.warnung_tage_vorher,
         f.sicherheitsrelevant, f.quittierung_erforderlich, f.push_reminder_sent, f.push_due_sent,
         f.notizen, f.is_archived, f.created_at, f.updated_at,
         (SELECT s.snoozed_until FROM attention_snooze s
          WHERE s.mandant_id = f.mandant_id AND s.item_key = 'wartung:' || f.id) AS erinnern_ab,
         a.was AS equipment_was,
         ${TRANSPORT_NAME_SQL} AS transport_name
  FROM faelligkeiten f
  LEFT JOIN ausruestungsgegenstaende a ON a.id = f.equipment_id AND a.mandant_id = f.mandant_id
  LEFT JOIN transportmittel t ON t.id = f.transport_id AND t.mandant_id = f.mandant_id`

/** Fälligkeiten eines Teams – erster Bind-Wert ist immer `mandantId`, weitere Bedingungen mit `AND` */
const FAELLIGKEIT_SELECT = `${FAELLIGKEIT_SPALTEN}
  WHERE f.mandant_id = ?`


/** Historie eines Teams – erster Bind-Wert `mandantId`; Name über die Mitgliedschaft im selben Team */
const HISTORIE_SELECT = `
  SELECT h.id, h.faelligkeit_id, h.ereignis_typ, h.datum, h.user_id, h.notiz, h.created_at,
         COALESCE(m.name, u.email) AS user_name
  FROM faelligkeiten_historie h
  LEFT JOIN users u ON u.id = h.user_id
  LEFT JOIN mandant_mitglieder mm ON mm.user_id = h.user_id AND mm.mandant_id = h.mandant_id
  LEFT JOIN mitreisende m ON m.id = mm.mitreisender_id
  WHERE h.mandant_id = ?`

function mapFaelligkeitRow(row: Record<string, unknown>): Faelligkeit {
  const item: Faelligkeit = {
    id: String(row.id),
    name: String(row.name),
    kategorie: String(row.kategorie) as FaelligkeitKategorie,
    typ: normalizeFaelligkeitTyp(String(row.typ)),
    equipment_id: row.equipment_id != null ? String(row.equipment_id) : null,
    transport_id: row.transport_id != null ? String(row.transport_id) : null,
    bezug_datum: row.bezug_datum != null ? String(row.bezug_datum) : null,
    gueltig_bis: row.gueltig_bis != null ? String(row.gueltig_bis) : null,
    letzte_erledigung_am:
      row.letzte_erledigung_am != null ? String(row.letzte_erledigung_am) : null,
    initial_erledigung_am:
      row.initial_erledigung_am != null ? String(row.initial_erledigung_am) : null,
    naechste_faelligkeit:
      row.naechste_faelligkeit != null ? String(row.naechste_faelligkeit) : null,
    intervall_einheit:
      row.intervall_einheit != null
        ? (String(row.intervall_einheit) as FaelligkeitIntervallEinheit)
        : null,
    intervall_wert: row.intervall_wert != null ? Number(row.intervall_wert) : null,
    intervall_rhythmus: normalizeIntervallRhythmus(
      row.intervall_rhythmus != null
        ? (String(row.intervall_rhythmus) as FaelligkeitIntervallRhythmus)
        : null
    ),
    warnung_tage_vorher: Number(row.warnung_tage_vorher ?? 30),
    sicherheitsrelevant: !!(row.sicherheitsrelevant ?? 0),
    quittierung_erforderlich: !!(row.quittierung_erforderlich ?? 0),
    push_reminder_sent: !!(row.push_reminder_sent ?? 0),
    push_due_sent: !!(row.push_due_sent ?? 0),
    notizen: row.notizen != null ? String(row.notizen) : null,
    is_archived: !!(row.is_archived ?? 0),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    equipment_was: row.equipment_was != null ? String(row.equipment_was) : null,
    transport_name: row.transport_name != null ? String(row.transport_name) : null,
    erinnern_ab: row.erinnern_ab != null ? String(row.erinnern_ab) : null,
    ...(row.mandant_id != null ? { mandant_id: String(row.mandant_id) } : {}),
  }
  item.ampel_status = computeAmpelStatus(item)
  return item
}

function mapHistorieRow(row: Record<string, unknown>): FaelligkeitHistorie {
  return {
    id: String(row.id),
    faelligkeit_id: String(row.faelligkeit_id),
    ereignis_typ: String(row.ereignis_typ) as FaelligkeitEreignisTyp,
    datum: String(row.datum),
    user_id: row.user_id != null ? String(row.user_id) : null,
    notiz: row.notiz != null ? String(row.notiz) : null,
    created_at: String(row.created_at || ''),
    user_name: row.user_name != null ? String(row.user_name) : null,
  }
}

export async function getFaelligkeiten(
  db: D1Database,
  mandantId: string,
  options?: { includeArchived?: boolean; equipmentId?: string; transportId?: string }
): Promise<Faelligkeit[]> {
  try {
    const conditions: string[] = []
    const binds: string[] = [mandantId]
    if (!options?.includeArchived) {
      conditions.push('f.is_archived = 0')
    }
    if (options?.equipmentId) {
      conditions.push('f.equipment_id = ?')
      binds.push(options.equipmentId)
    }
    if (options?.transportId) {
      conditions.push('f.transport_id = ?')
      binds.push(options.transportId)
    }
    const where = conditions.map((c) => `AND ${c}`).join(' ')
    const res = await db
      .prepare(
        `${FAELLIGKEIT_SELECT} ${where}
         ORDER BY
           CASE WHEN f.naechste_faelligkeit IS NULL THEN 1 ELSE 0 END,
           f.naechste_faelligkeit ASC,
           f.name COLLATE NOCASE ASC`
      )
      .bind(...binds)
      .all<Record<string, unknown>>()
    return (res.results || []).map(mapFaelligkeitRow)
  } catch (error) {
    console.error('Error getFaelligkeiten:', error)
    return []
  }
}

/** Hub/Attention: ohne Equipment-/Transport-Joins (nur Ampel + Name). */
export async function getFaelligkeitenForHub(db: D1Database, mandantId: string): Promise<Faelligkeit[]> {
  try {
    const res = await db
      .prepare(
        `SELECT f.id, f.name, f.kategorie, f.typ,
                f.equipment_id, f.transport_id,
                f.bezug_datum, f.gueltig_bis, f.letzte_erledigung_am, f.initial_erledigung_am, f.naechste_faelligkeit,
                f.intervall_einheit, f.intervall_wert, f.intervall_rhythmus, f.warnung_tage_vorher,
                f.sicherheitsrelevant, f.is_archived
         FROM faelligkeiten f
         WHERE f.mandant_id = ? AND f.is_archived = 0
         ORDER BY
           CASE WHEN f.naechste_faelligkeit IS NULL THEN 1 ELSE 0 END,
           f.naechste_faelligkeit ASC,
           f.name COLLATE NOCASE ASC`
      )
      .bind(mandantId)
      .all<Record<string, unknown>>()
    return (res.results || []).map(mapFaelligkeitRow)
  } catch (error) {
    console.error('Error getFaelligkeitenForHub:', error)
    return []
  }
}

export async function getFaelligkeit(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<Faelligkeit | null> {
  try {
    const row = await db
      .prepare(`${FAELLIGKEIT_SELECT} AND f.id = ?`)
      .bind(mandantId, id)
      .first<Record<string, unknown>>()
    if (!row) return null
    return mapFaelligkeitRow(row)
  } catch (error) {
    console.error('Error getFaelligkeit:', error)
    return null
  }
}

export async function getFaelligkeitDashboard(
  db: D1Database,
  mandantId: string
): Promise<FaelligkeitDashboard> {
  const items = await getFaelligkeiten(db, mandantId)
  const dashboard: FaelligkeitDashboard = {
    ueberfaellig: [],
    bald_faellig: [],
    ok: [],
    nur_info: [],
  }
  for (const item of items) {
    const status = item.ampel_status ?? 'ok'
    dashboard[status].push(item)
  }
  return dashboard
}

/** Zuletzt Erledigtes, auch von einmaligen Terminen, die danach aus der Liste verschwinden */
export async function getZuletztErledigt(db: D1Database, mandantId: string, limit = 3): Promise<ZuletztErledigt[]> {
  const res = await db
    .prepare(
      `SELECT h.id, h.faelligkeit_id, h.datum, f.name
       FROM faelligkeiten_historie h
       JOIN faelligkeiten f ON f.id = h.faelligkeit_id AND f.mandant_id = h.mandant_id
       WHERE h.mandant_id = ? AND h.ereignis_typ = 'erledigt'
       ORDER BY h.datum DESC, h.created_at DESC
       LIMIT ?`
    )
    .bind(mandantId, limit)
    .all<ZuletztErledigt>()
  return (res.results || []).map((z) => ({ ...z, datum: normalizeCalendarDate(z.datum) }))
}

/** Alle Fälligkeiten mit Ausrüstungs-Zuordnung (ohne ID-Liste, z. B. für Ausrüstungs-Übersicht). */
export async function getAllFaelligkeitEquipmentLinks(
  db: D1Database,
  mandantId: string
): Promise<{
  ampel: Map<string, FaelligkeitAmpelStatus>
  faelligkeitId: Map<string, string>
}> {
  const ampel = new Map<string, FaelligkeitAmpelStatus>()
  const faelligkeitId = new Map<string, string>()
  try {
    const res = await db
      .prepare(
        `${FAELLIGKEIT_SELECT}
         AND f.is_archived = 0 AND f.equipment_id IS NOT NULL`
      )
      .bind(mandantId)
      .all<Record<string, unknown>>()
    const rank: Record<FaelligkeitAmpelStatus, number> = {
      ueberfaellig: 4,
      bald_faellig: 3,
      ok: 2,
      nur_info: 1,
    }
    for (const row of res.results || []) {
      const item = mapFaelligkeitRow(row)
      if (!item.equipment_id) continue
      const prev = ampel.get(item.equipment_id)
      const status = item.ampel_status ?? 'ok'
      if (!prev || rank[status] > rank[prev]) {
        ampel.set(item.equipment_id, status)
        faelligkeitId.set(item.equipment_id, item.id)
      }
    }
  } catch (error) {
    console.error('Error getAllFaelligkeitEquipmentLinks:', error)
  }
  return { ampel, faelligkeitId }
}

/** Batch: schlechtester Ampel-Status und zugehörige Fälligkeit pro equipment_id. */
export async function getFaelligkeitSummaryByEquipmentIds(
  db: D1Database,
  mandantId: string,
  equipmentIds: string[]
): Promise<{
  ampel: Map<string, FaelligkeitAmpelStatus>
  faelligkeitId: Map<string, string>
}> {
  const ampel = new Map<string, FaelligkeitAmpelStatus>()
  const faelligkeitId = new Map<string, string>()
  if (equipmentIds.length === 0) return { ampel, faelligkeitId }
  const unique = [...new Set(equipmentIds)]
  const placeholders = unique.map(() => '?').join(', ')
  try {
    const res = await db
      .prepare(
        `${FAELLIGKEIT_SELECT}
         AND f.is_archived = 0 AND f.equipment_id IN (${placeholders})`
      )
      .bind(mandantId, ...unique)
      .all<Record<string, unknown>>()
    const rank: Record<FaelligkeitAmpelStatus, number> = {
      ueberfaellig: 4,
      bald_faellig: 3,
      ok: 2,
      nur_info: 1,
    }
    for (const row of res.results || []) {
      const item = mapFaelligkeitRow(row)
      if (!item.equipment_id) continue
      const prev = ampel.get(item.equipment_id)
      const status = item.ampel_status ?? 'ok'
      if (!prev || rank[status] > rank[prev]) {
        ampel.set(item.equipment_id, status)
        faelligkeitId.set(item.equipment_id, item.id)
      }
    }
  } catch (error) {
    console.error('Error getFaelligkeitSummaryByEquipmentIds:', error)
  }
  return { ampel, faelligkeitId }
}

/** Batch: schlechtester Ampel-Status pro equipment_id (für Badge). */
export async function getFaelligkeitAmpelByEquipmentIds(
  db: D1Database,
  mandantId: string,
  equipmentIds: string[]
): Promise<Map<string, FaelligkeitAmpelStatus>> {
  const { ampel } = await getFaelligkeitSummaryByEquipmentIds(db, mandantId, equipmentIds)
  return ampel
}

/** Anzahl Fälligkeiten pro transport_id. */
export async function getFaelligkeitCountByTransportIds(
  db: D1Database,
  mandantId: string,
  transportIds: string[]
): Promise<Map<string, number>> {
  const map = new Map<string, number>()
  if (transportIds.length === 0) return map
  const unique = [...new Set(transportIds)]
  const placeholders = unique.map(() => '?').join(', ')
  try {
    const res = await db
      .prepare(
        `SELECT transport_id, COUNT(*) AS cnt
         FROM faelligkeiten
         WHERE mandant_id = ? AND is_archived = 0 AND transport_id IN (${placeholders})
         GROUP BY transport_id`
      )
      .bind(mandantId, ...unique)
      .all<{ transport_id: string; cnt: number }>()
    for (const row of res.results || []) {
      map.set(String(row.transport_id), Number(row.cnt))
    }
  } catch (error) {
    console.error('Error getFaelligkeitCountByTransportIds:', error)
  }
  return map
}

/**
 * Gehören Ausrüstung bzw. Transportmittel zum Team? Verhindert, dass eine Fälligkeit auf einen
 * Gegenstand eines anderen Teams zeigt. `null`/fehlend gilt als erlaubt.
 */
export async function faelligkeitReferenzenImTeam(
  db: D1Database,
  mandantId: string,
  refs: { equipment_id?: string | null; transport_id?: string | null }
): Promise<boolean> {
  if (refs.equipment_id) {
    const a = await db
      .prepare('SELECT 1 AS x FROM ausruestungsgegenstaende WHERE id = ? AND mandant_id = ?')
      .bind(refs.equipment_id, mandantId)
      .first<{ x: number }>()
    if (!a) return false
  }
  if (refs.transport_id) {
    const t = await db
      .prepare('SELECT 1 AS x FROM transportmittel WHERE id = ? AND mandant_id = ?')
      .bind(refs.transport_id, mandantId)
      .first<{ x: number }>()
    if (!t) return false
  }
  return true
}

export async function createFaelligkeit(
  db: D1Database,
  mandantId: string,
  data: {
    name: string
    kategorie?: FaelligkeitKategorie
    typ: FaelligkeitTyp
    equipment_id?: string | null
    transport_id?: string | null
    bezug_datum?: string | null
    gueltig_bis?: string | null
    letzte_erledigung_am?: string | null
    intervall_einheit?: FaelligkeitIntervallEinheit | null
    intervall_wert?: number | null
    intervall_rhythmus?: FaelligkeitIntervallRhythmus | null
    warnung_tage_vorher?: number
    sicherheitsrelevant?: boolean
    quittierung_erforderlich?: boolean
    notizen?: string | null
  }
): Promise<Faelligkeit | null> {
  try {
    // Referenzen prüft die Route vorher (faelligkeitReferenzenImTeam) und antwortet mit 404
    const id = crypto.randomUUID()
    const persisted = computePersistedFaelligkeitFields({
      typ: data.typ,
      bezug_datum: data.bezug_datum,
      gueltig_bis: data.gueltig_bis,
      letzte_erledigung_am: data.letzte_erledigung_am,
      intervall_einheit: data.intervall_einheit,
      intervall_wert: data.intervall_wert,
      intervall_rhythmus: normalizeIntervallRhythmus(data.intervall_rhythmus),
    })
    await db
      .prepare(
        `INSERT INTO faelligkeiten (
          id, mandant_id, name, kategorie, typ, equipment_id, transport_id,
          bezug_datum, gueltig_bis, letzte_erledigung_am, initial_erledigung_am, naechste_faelligkeit,
          intervall_einheit, intervall_wert, intervall_rhythmus, warnung_tage_vorher,
          sicherheitsrelevant, quittierung_erforderlich, notizen
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        mandantId,
        data.name,
        data.kategorie ?? 'sonstiges',
        data.typ,
        data.equipment_id ?? null,
        data.transport_id ?? null,
        data.bezug_datum ? normalizeCalendarDate(data.bezug_datum) : null,
        persisted.gueltig_bis,
        data.letzte_erledigung_am ? normalizeCalendarDate(data.letzte_erledigung_am) : null,
        data.letzte_erledigung_am ? normalizeCalendarDate(data.letzte_erledigung_am) : null,
        persisted.naechste_faelligkeit,
        data.intervall_einheit ?? null,
        data.intervall_wert ?? null,
        normalizeIntervallRhythmus(data.intervall_rhythmus),
        data.warnung_tage_vorher ?? 30,
        data.sicherheitsrelevant ? 1 : 0,
        data.quittierung_erforderlich ? 1 : 0,
        data.notizen ?? null
      )
      .run()
    return getFaelligkeit(db, mandantId, id)
  } catch (error) {
    console.error('Error createFaelligkeit:', error)
    return null
  }
}

export async function updateFaelligkeit(
  db: D1Database,
  mandantId: string,
  id: string,
  updates: Partial<{
    name: string
    kategorie: FaelligkeitKategorie
    typ: FaelligkeitTyp
    equipment_id: string | null
    transport_id: string | null
    bezug_datum: string | null
    gueltig_bis: string | null
    letzte_erledigung_am: string | null
    intervall_einheit: FaelligkeitIntervallEinheit | null
    intervall_wert: number | null
    intervall_rhythmus: FaelligkeitIntervallRhythmus | null
    warnung_tage_vorher: number
    sicherheitsrelevant: boolean
    quittierung_erforderlich: boolean
    notizen: string | null
    is_archived: boolean
    push_reminder_sent: boolean
    push_due_sent: boolean
  }>
): Promise<Faelligkeit | null> {
  try {
    const existing = await getFaelligkeit(db, mandantId, id)
    if (!existing) return null
    if (!(await faelligkeitReferenzenImTeam(db, mandantId, updates))) return null

    const merged = {
      typ: updates.typ ?? existing.typ,
      bezug_datum:
        updates.bezug_datum !== undefined ? updates.bezug_datum : existing.bezug_datum,
      gueltig_bis:
        updates.gueltig_bis !== undefined ? updates.gueltig_bis : existing.gueltig_bis,
      letzte_erledigung_am:
        updates.letzte_erledigung_am !== undefined
          ? updates.letzte_erledigung_am
          : existing.letzte_erledigung_am,
      intervall_einheit:
        updates.intervall_einheit !== undefined
          ? updates.intervall_einheit
          : existing.intervall_einheit,
      intervall_wert:
        updates.intervall_wert !== undefined ? updates.intervall_wert : existing.intervall_wert,
      intervall_rhythmus:
        updates.intervall_rhythmus !== undefined
          ? updates.intervall_rhythmus
          : existing.intervall_rhythmus,
    }
    const persisted = computePersistedFaelligkeitFields(merged)

    const fields: string[] = []
    const values: (string | number | null)[] = []

    const setField = (col: string, val: string | number | null) => {
      fields.push(`${col} = ?`)
      values.push(val)
    }

    if (updates.name !== undefined) setField('name', updates.name)
    if (updates.kategorie !== undefined) setField('kategorie', updates.kategorie)
    if (updates.typ !== undefined) setField('typ', updates.typ)
    if (updates.equipment_id !== undefined) setField('equipment_id', updates.equipment_id)
    if (updates.transport_id !== undefined) setField('transport_id', updates.transport_id)
    if (updates.bezug_datum !== undefined) {
      setField('bezug_datum', updates.bezug_datum ? normalizeCalendarDate(updates.bezug_datum) : null)
    }
    if (
      updates.gueltig_bis !== undefined ||
      updates.typ !== undefined ||
      updates.bezug_datum !== undefined ||
      updates.intervall_einheit !== undefined ||
      updates.intervall_wert !== undefined
    ) {
      setField('gueltig_bis', persisted.gueltig_bis)
    }
    if (updates.letzte_erledigung_am !== undefined) {
      setField(
        'letzte_erledigung_am',
        updates.letzte_erledigung_am
          ? normalizeCalendarDate(updates.letzte_erledigung_am)
          : null
      )
    }
    if (
      updates.letzte_erledigung_am !== undefined ||
      updates.typ !== undefined ||
      updates.intervall_einheit !== undefined ||
      updates.intervall_wert !== undefined ||
      updates.intervall_rhythmus !== undefined ||
      updates.gueltig_bis !== undefined ||
      updates.bezug_datum !== undefined
    ) {
      setField('naechste_faelligkeit', persisted.naechste_faelligkeit)
      // Neuer Termin: wieder erinnern, auch wenn für den alten schon alles verschickt ist
      if (persisted.naechste_faelligkeit !== existing.naechste_faelligkeit) {
        if (updates.push_reminder_sent === undefined) setField('push_reminder_sent', 0)
        if (updates.push_due_sent === undefined) setField('push_due_sent', 0)
      }
    }
    if (updates.intervall_einheit !== undefined) {
      setField('intervall_einheit', updates.intervall_einheit)
    }
    if (updates.intervall_wert !== undefined) setField('intervall_wert', updates.intervall_wert)
    if (updates.intervall_rhythmus !== undefined) {
      setField('intervall_rhythmus', normalizeIntervallRhythmus(updates.intervall_rhythmus))
    }
    if (updates.warnung_tage_vorher !== undefined) {
      setField('warnung_tage_vorher', updates.warnung_tage_vorher)
    }
    if (updates.sicherheitsrelevant !== undefined) {
      setField('sicherheitsrelevant', updates.sicherheitsrelevant ? 1 : 0)
    }
    if (updates.quittierung_erforderlich !== undefined) {
      setField('quittierung_erforderlich', updates.quittierung_erforderlich ? 1 : 0)
    }
    if (updates.notizen !== undefined) setField('notizen', updates.notizen)
    if (updates.is_archived !== undefined) setField('is_archived', updates.is_archived ? 1 : 0)
    if (updates.push_reminder_sent !== undefined) {
      setField('push_reminder_sent', updates.push_reminder_sent ? 1 : 0)
    }
    if (updates.push_due_sent !== undefined) {
      setField('push_due_sent', updates.push_due_sent ? 1 : 0)
    }

    if (fields.length === 0) return existing

    values.push(id, mandantId)
    await db
      .prepare(`UPDATE faelligkeiten SET ${fields.join(', ')} WHERE id = ? AND mandant_id = ?`)
      .bind(...values)
      .run()
    return getFaelligkeit(db, mandantId, id)
  } catch (error) {
    console.error('Error updateFaelligkeit:', error)
    return null
  }
}

export type EquipmentFaelligkeitDisposition =
  | 'keep'
  | 'archive'
  | 'transfer'
  | 'archive_and_create'

export async function applyEquipmentFaelligkeitDisposition(
  db: D1Database,
  mandantId: string,
  sourceEquipmentId: string,
  disposition: EquipmentFaelligkeitDisposition,
  opts?: { successorId?: string; successorAnschaffungsdatum?: string | null }
): Promise<boolean> {
  if (disposition === 'keep') return true
  const open = await getFaelligkeiten(db, mandantId, { equipmentId: sourceEquipmentId })
  if (open.length === 0) return true

  try {
    if (disposition === 'archive') {
      for (const item of open) {
        const updated = await updateFaelligkeit(db, mandantId, item.id, { is_archived: true })
        if (!updated) return false
      }
      return true
    }

    const successorId = opts?.successorId
    if (!successorId) return false
    const successorBezug = opts?.successorAnschaffungsdatum
      ? normalizeCalendarDate(opts.successorAnschaffungsdatum)
      : null

    if (disposition === 'transfer') {
      for (const item of open) {
        const patch: Parameters<typeof updateFaelligkeit>[3] = { equipment_id: successorId }
        if (item.typ === 'alter_anzeige' && successorBezug) {
          patch.bezug_datum = successorBezug
        }
        const updated = await updateFaelligkeit(db, mandantId, item.id, patch)
        if (!updated) return false
      }
      return true
    }

    for (const item of open) {
      const archived = await updateFaelligkeit(db, mandantId, item.id, { is_archived: true })
      if (!archived) return false
      const created = await createFaelligkeit(db, mandantId, {
        name: item.name,
        kategorie: item.kategorie,
        typ: item.typ,
        equipment_id: successorId,
        transport_id: item.transport_id,
        bezug_datum:
          item.typ === 'alter_anzeige' ? successorBezug || item.bezug_datum : item.bezug_datum,
        gueltig_bis: item.gueltig_bis,
        letzte_erledigung_am:
          item.typ === 'intervall' ? todayInAppTimezone() : item.letzte_erledigung_am,
        intervall_einheit: item.intervall_einheit,
        intervall_wert: item.intervall_wert,
        intervall_rhythmus: item.intervall_rhythmus,
        warnung_tage_vorher: item.warnung_tage_vorher,
        sicherheitsrelevant: item.sicherheitsrelevant,
        quittierung_erforderlich: item.quittierung_erforderlich,
        notizen: item.notizen,
      })
      if (!created) return false
    }
    return true
  } catch (error) {
    console.error('Error applyEquipmentFaelligkeitDisposition:', error)
    return false
  }
}

export async function deleteFaelligkeit(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    const r = await db
      .prepare('DELETE FROM faelligkeiten WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    return r.success && (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleteFaelligkeit:', error)
    return false
  }
}

export async function getFaelligkeitHistorieView(
  db: D1Database,
  mandantId: string,
  faelligkeitId: string,
  limit = 50,
  offset = 0
): Promise<FaelligkeitHistorieView | null> {
  const faelligkeit = await getFaelligkeit(db, mandantId, faelligkeitId)
  if (!faelligkeit) return null
  const entries = await getFaelligkeitHistorie(db, mandantId, faelligkeitId, limit, offset)
  return {
    initial: faelligkeitToHistorieInitial(faelligkeit),
    entries,
  }
}

export async function getFaelligkeitHistorie(
  db: D1Database,
  mandantId: string,
  faelligkeitId: string,
  limit = 50,
  offset = 0
): Promise<FaelligkeitHistorie[]> {
  try {
    const res = await db
      .prepare(
        `${HISTORIE_SELECT}
         AND h.faelligkeit_id = ?
         ORDER BY h.datum DESC, h.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(mandantId, faelligkeitId, limit, offset)
      .all<Record<string, unknown>>()
    return (res.results || []).map(mapHistorieRow)
  } catch (error) {
    console.error('Error getFaelligkeitHistorie:', error)
    return []
  }
}

export async function getFaelligkeitHistorieEntry(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<FaelligkeitHistorie | null> {
  try {
    const row = await db
      .prepare(`${HISTORIE_SELECT} AND h.id = ?`)
      .bind(mandantId, id)
      .first<Record<string, unknown>>()
    return row ? mapHistorieRow(row) : null
  } catch (error) {
    console.error('Error getFaelligkeitHistorieEntry:', error)
    return null
  }
}

async function getFaelligkeitHistorieRow(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<FaelligkeitHistorie | null> {
  return getFaelligkeitHistorieEntry(db, mandantId, id)
}

/** Zuletzt erledigt laut Verlauf, sonst der beim Anlegen eingetragene Tag */
async function recomputeLetzteErledigungFromHistorie(
  db: D1Database,
  mandantId: string,
  faelligkeitId: string
): Promise<void> {
  const row = await db
    .prepare(
      `SELECT datum FROM faelligkeiten_historie
       WHERE faelligkeit_id = ? AND mandant_id = ? AND ereignis_typ = 'erledigt'
       ORDER BY datum DESC, created_at DESC
       LIMIT 1`
    )
    .bind(faelligkeitId, mandantId)
    .first<{ datum: string }>()

  const faelligkeit = await getFaelligkeit(db, mandantId, faelligkeitId)
  if (!faelligkeit) return

  await updateFaelligkeit(db, mandantId, faelligkeitId, {
    letzte_erledigung_am: row ? normalizeCalendarDate(row.datum) : faelligkeit.initial_erledigung_am,
    // Einmaliger Termin ohne „erledigt“ im Verlauf ist wieder offen
    ...(faelligkeit.typ === 'festes_datum' && faelligkeit.is_archived && !row ? { is_archived: false } : {}),
    push_reminder_sent: false,
    push_due_sent: false,
  })
}

/** Nur wirklich Erledigtes verschiebt den nächsten Termin – „gesehen“ (`quittiert`) nicht. */
function historieAffectsLetzteErledigung(ereignisTyp: FaelligkeitEreignisTyp): boolean {
  return ereignisTyp === 'erledigt'
}

export async function addFaelligkeitHistorie(
  db: D1Database,
  mandantId: string,
  data: {
    faelligkeit_id: string
    ereignis_typ: FaelligkeitEreignisTyp
    datum?: string
    user_id?: string | null
    notiz?: string | null
    updateLetzteErledigung?: boolean
    bezug_datum?: string | null
    gueltig_bis?: string | null
  }
): Promise<FaelligkeitHistorie | null> {
  try {
    const id = crypto.randomUUID()
    const datum = data.datum ? normalizeCalendarDate(data.datum) : todayInAppTimezone()
    // Nur zu einer Fälligkeit des Teams; mandant_id kommt vom Eltern-Datensatz
    const ins = await db
      .prepare(
        `INSERT INTO faelligkeiten_historie (id, faelligkeit_id, ereignis_typ, datum, user_id, notiz, mandant_id)
         SELECT ?, f.id, ?, ?, ?, ?, f.mandant_id
         FROM faelligkeiten f WHERE f.id = ? AND f.mandant_id = ?`
      )
      .bind(id, data.ereignis_typ, datum, data.user_id ?? null, data.notiz ?? null, data.faelligkeit_id, mandantId)
      .run()
    if ((ins.meta?.changes ?? 0) === 0) return null

    if (
      data.updateLetzteErledigung !== false &&
      historieAffectsLetzteErledigung(data.ereignis_typ)
    ) {
      const patch: Parameters<typeof updateFaelligkeit>[3] = {
        letzte_erledigung_am: datum,
        push_reminder_sent: false,
        push_due_sent: false,
      }

      const faelligkeit = await getFaelligkeit(db, mandantId, data.faelligkeit_id)
      if (faelligkeit?.typ === 'alter_anzeige') {
        if (data.bezug_datum !== undefined) {
          patch.bezug_datum = data.bezug_datum ? normalizeCalendarDate(data.bezug_datum) : null
        }
        if (data.gueltig_bis !== undefined) {
          patch.gueltig_bis = data.gueltig_bis ? normalizeCalendarDate(data.gueltig_bis) : null
        }
      } else if (faelligkeit?.typ === 'festes_datum') {
        // Einmaliger Termin: mit neuem Datum geht es weiter, sonst ist er fertig
        if (data.gueltig_bis) patch.gueltig_bis = normalizeCalendarDate(data.gueltig_bis)
        else patch.is_archived = true
      }

      await updateFaelligkeit(db, mandantId, data.faelligkeit_id, patch)
      await db
        .prepare('DELETE FROM attention_snooze WHERE mandant_id = ? AND item_key = ?')
        .bind(mandantId, `wartung:${data.faelligkeit_id}`)
        .run()
    }

    const row = await db
      .prepare(`${HISTORIE_SELECT} AND h.id = ?`)
      .bind(mandantId, id)
      .first<Record<string, unknown>>()
    return row ? mapHistorieRow(row) : null
  } catch (error) {
    console.error('Error addFaelligkeitHistorie:', error)
    return null
  }
}

export async function updateFaelligkeitHistorie(
  db: D1Database,
  mandantId: string,
  id: string,
  updates: {
    ereignis_typ?: FaelligkeitEreignisTyp
    datum?: string
    notiz?: string | null
  }
): Promise<FaelligkeitHistorie | null> {
  try {
    const existing = await getFaelligkeitHistorieRow(db, mandantId, id)
    if (!existing) return null

    const fields: string[] = []
    const values: (string | null)[] = []
    const nextTyp = updates.ereignis_typ ?? existing.ereignis_typ

    if (updates.ereignis_typ !== undefined) {
      fields.push('ereignis_typ = ?')
      values.push(updates.ereignis_typ)
    }
    if (updates.datum !== undefined) {
      fields.push('datum = ?')
      values.push(normalizeCalendarDate(updates.datum))
    }
    if (updates.notiz !== undefined) {
      fields.push('notiz = ?')
      values.push(updates.notiz)
    }

    if (fields.length === 0) return existing

    values.push(id, mandantId)
    await db
      .prepare(`UPDATE faelligkeiten_historie SET ${fields.join(', ')} WHERE id = ? AND mandant_id = ?`)
      .bind(...values)
      .run()

    if (
      historieAffectsLetzteErledigung(existing.ereignis_typ) ||
      historieAffectsLetzteErledigung(nextTyp)
    ) {
      await recomputeLetzteErledigungFromHistorie(db, mandantId, existing.faelligkeit_id)
    }

    return getFaelligkeitHistorieRow(db, mandantId, id)
  } catch (error) {
    console.error('Error updateFaelligkeitHistorie:', error)
    return null
  }
}

export async function deleteFaelligkeitHistorie(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<boolean> {
  try {
    const existing = await getFaelligkeitHistorieRow(db, mandantId, id)
    if (!existing) return false

    const r = await db
      .prepare('DELETE FROM faelligkeiten_historie WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    if ((r.meta.changes ?? 0) === 0) return false

    if (historieAffectsLetzteErledigung(existing.ereignis_typ)) {
      await recomputeLetzteErledigungFromHistorie(db, mandantId, existing.faelligkeit_id)
    }
    return true
  } catch (error) {
    console.error('Error deleteFaelligkeitHistorie:', error)
    return false
  }
}

export async function getWartungStatusForIntegration(
  db: D1Database,
  mandantId: string
): Promise<{
  overdue_count: number
  due_soon_count: number
  items: Array<{
    id: string
    name: string
    ampel_status: FaelligkeitAmpelStatus
    naechste_faelligkeit: string | null
  }>
}> {
  const items = await getFaelligkeiten(db, mandantId)
  const relevant = items.filter((i) => i.ampel_status === 'ueberfaellig' || i.ampel_status === 'bald_faellig')
  return {
    overdue_count: items.filter((i) => i.ampel_status === 'ueberfaellig').length,
    due_soon_count: items.filter((i) => i.ampel_status === 'bald_faellig').length,
    items: relevant.slice(0, 20).map((i) => ({
      id: i.id,
      name: i.name,
      ampel_status: i.ampel_status ?? 'ok',
      naechste_faelligkeit: i.naechste_faelligkeit,
    })),
  }
}

/** Tageslauf (#408): Erinnerungen eines Teams; `today` ist der Kalendertag in der Team-Zeitzone */
export async function listFaelligkeitenDueForPush(
  db: D1Database,
  mandantId: string,
  today: string = todayInAppTimezone()
): Promise<Faelligkeit[]> {
  try {
    const res = await db
      .prepare(
        `${FAELLIGKEIT_SELECT}
         AND f.is_archived = 0
           AND f.naechste_faelligkeit IS NOT NULL
           AND f.naechste_faelligkeit != ''
           AND COALESCE(f.push_reminder_sent, 0) = 0
           AND julianday(f.naechste_faelligkeit) - julianday(?) <= f.warnung_tage_vorher
           AND NOT EXISTS (
             SELECT 1 FROM attention_snooze s
             WHERE s.mandant_id = f.mandant_id AND s.item_key = 'wartung:' || f.id AND s.snoozed_until > ?
           )`
      )
      .bind(mandantId, today, today)
      .all<Record<string, unknown>>()
    return (res.results || []).map(mapFaelligkeitRow)
  } catch (error) {
    console.error('Error listFaelligkeitenDueForPush:', error)
    return []
  }
}

/** Tageslauf (#408): Fälligkeiten eines Teams, deren Fälligkeitstag erreicht ist (Webhook „due“) */
export async function listFaelligkeitenDueForWebhook(
  db: D1Database,
  mandantId: string,
  today: string = todayInAppTimezone()
): Promise<Faelligkeit[]> {
  try {
    const res = await db
      .prepare(
        `${FAELLIGKEIT_SELECT}
         AND f.is_archived = 0
           AND f.naechste_faelligkeit IS NOT NULL
           AND f.naechste_faelligkeit != ''
           AND COALESCE(f.push_due_sent, 0) = 0
           AND f.naechste_faelligkeit <= ?`
      )
      .bind(mandantId, today)
      .all<Record<string, unknown>>()
    return (res.results || []).map(mapFaelligkeitRow)
  } catch (error) {
    console.error('Error listFaelligkeitenDueForWebhook:', error)
    return []
  }
}

/** Tageslauf: Termine, die genau seit `tage` Tagen überfällig sind (einmaliges Nachhaken) */
export async function listFaelligkeitenUeberfaelligSeit(
  db: D1Database,
  mandantId: string,
  today: string,
  tage: number
): Promise<Faelligkeit[]> {
  try {
    const res = await db
      .prepare(`${FAELLIGKEIT_SELECT} AND f.is_archived = 0 AND f.naechste_faelligkeit = ?`)
      .bind(mandantId, addCalendarDays(today, -tage))
      .all<Record<string, unknown>>()
    return (res.results || []).map(mapFaelligkeitRow)
  } catch (error) {
    console.error('Error listFaelligkeitenUeberfaelligSeit:', error)
    return []
  }
}

/** „Später erinnern“: Nach Ablauf kommt die Erinnerung noch einmal */
export async function erinnerungZuruecksetzen(db: D1Database, mandantId: string, id: string): Promise<void> {
  await db
    .prepare('UPDATE faelligkeiten SET push_reminder_sent = 0 WHERE id = ? AND mandant_id = ?')
    .bind(id, mandantId)
    .run()
}

/** Cron: als erinnert markieren – IDs aus der Liste über alle Teams */
export async function markFaelligkeitPushSent(
  db: D1Database,
  mandantId: string,
  ids: string[]
): Promise<void> {
  if (ids.length === 0) return
  const placeholders = ids.map(() => '?').join(', ')
  await db
    .prepare(
      `UPDATE faelligkeiten SET push_reminder_sent = 1 WHERE mandant_id = ? AND id IN (${placeholders})`
    )
    .bind(mandantId, ...ids)
    .run()
}

export async function markFaelligkeitDueSent(
  db: D1Database,
  mandantId: string,
  ids: string[]
): Promise<void> {
  if (ids.length === 0) return
  const placeholders = ids.map(() => '?').join(', ')
  await db
    .prepare(`UPDATE faelligkeiten SET push_due_sent = 1 WHERE mandant_id = ? AND id IN (${placeholders})`)
    .bind(mandantId, ...ids)
    .run()
}

/** Push-Empfänger für Wartung: Mitglieder des Teams mit Wartungs-Push und Abo (#408) */
export async function listUsersWithWartungPush(db: D1Database, mandantId: string): Promise<string[]> {
  const res = await db
    .prepare(
      `SELECT u.id AS id
       FROM users u
       JOIN mandant_mitglieder mm ON mm.user_id = u.id AND mm.mandant_id = ?
       WHERE u.push_notifications_enabled = 1
         AND COALESCE(u.push_wartung_faellig, 1) != 0
         AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id)`
    )
    .bind(mandantId)
    .all<{ id: string }>()
  return (res.results || []).map((r) => r.id)
}

export interface FaelligkeitVorlage {
  id: string
  name: string
  kategorie: FaelligkeitKategorie
  typ: FaelligkeitTyp
  intervall_einheit: FaelligkeitIntervallEinheit | null
  intervall_wert: number | null
  intervall_rhythmus: FaelligkeitIntervallRhythmus
  warnung_tage_vorher: number
  sicherheitsrelevant: boolean
  quittierung_erforderlich: boolean
  notizen: string | null
  hinweis: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

function mapFaelligkeitVorlageRow(row: Record<string, unknown>): FaelligkeitVorlage {
  return {
    id: String(row.id),
    name: String(row.name),
    kategorie: String(row.kategorie) as FaelligkeitKategorie,
    typ: normalizeFaelligkeitTyp(String(row.typ)),
    intervall_einheit:
      row.intervall_einheit != null
        ? (String(row.intervall_einheit) as FaelligkeitIntervallEinheit)
        : null,
    intervall_wert: row.intervall_wert != null ? Number(row.intervall_wert) : null,
    intervall_rhythmus: normalizeIntervallRhythmus(
      row.intervall_rhythmus != null
        ? (String(row.intervall_rhythmus) as FaelligkeitIntervallRhythmus)
        : null
    ),
    warnung_tage_vorher: Number(row.warnung_tage_vorher ?? 30),
    sicherheitsrelevant: !!(row.sicherheitsrelevant ?? 0),
    quittierung_erforderlich: !!(row.quittierung_erforderlich ?? 0),
    notizen: row.notizen != null ? String(row.notizen) : null,
    hinweis: row.hinweis != null ? String(row.hinweis) : null,
    sort_order: Number(row.sort_order ?? 0),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  }
}

export async function getFaelligkeitVorlagen(
  db: D1Database,
  mandantId: string
): Promise<FaelligkeitVorlage[]> {
  try {
    const res = await db
      .prepare(
        `SELECT id, name, kategorie, typ, intervall_einheit, intervall_wert, intervall_rhythmus,
                warnung_tage_vorher, sicherheitsrelevant, quittierung_erforderlich,
                notizen, hinweis, sort_order, created_at, updated_at
         FROM faelligkeit_vorlagen
         WHERE mandant_id = ?
         ORDER BY sort_order ASC, name COLLATE NOCASE ASC`
      )
      .bind(mandantId)
      .all<Record<string, unknown>>()
    return (res.results || []).map(mapFaelligkeitVorlageRow)
  } catch (error) {
    console.error('Error getFaelligkeitVorlagen:', error)
    return []
  }
}

export async function getFaelligkeitVorlage(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<FaelligkeitVorlage | null> {
  try {
    const row = await db
      .prepare(
        `SELECT id, name, kategorie, typ, intervall_einheit, intervall_wert, intervall_rhythmus,
                warnung_tage_vorher, sicherheitsrelevant, quittierung_erforderlich,
                notizen, hinweis, sort_order, created_at, updated_at
         FROM faelligkeit_vorlagen WHERE id = ? AND mandant_id = ?`
      )
      .bind(id, mandantId)
      .first<Record<string, unknown>>()
    return row ? mapFaelligkeitVorlageRow(row) : null
  } catch (error) {
    console.error('Error getFaelligkeitVorlage:', error)
    return null
  }
}

async function nextFaelligkeitVorlageSortOrder(db: D1Database, mandantId: string): Promise<number> {
  try {
    const row = await db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM faelligkeit_vorlagen WHERE mandant_id = ?')
      .bind(mandantId)
      .first<{ max_sort: number }>()
    return Number(row?.max_sort ?? 0) + 10
  } catch {
    return 0
  }
}

export async function createFaelligkeitVorlage(
  db: D1Database,
  mandantId: string,
  data: {
    name: string
    kategorie?: FaelligkeitKategorie
    typ: FaelligkeitTyp
    intervall_einheit?: FaelligkeitIntervallEinheit | null
    intervall_wert?: number | null
    intervall_rhythmus?: FaelligkeitIntervallRhythmus | null
    warnung_tage_vorher?: number
    sicherheitsrelevant?: boolean
    quittierung_erforderlich?: boolean
    notizen?: string | null
    hinweis?: string | null
    sort_order?: number
  }
): Promise<FaelligkeitVorlage | null> {
  try {
    const id = crypto.randomUUID()
    const sortOrder =
      data.sort_order !== undefined ? data.sort_order : await nextFaelligkeitVorlageSortOrder(db, mandantId)
    await db
      .prepare(
        `INSERT INTO faelligkeit_vorlagen (
          id, mandant_id, name, kategorie, typ, intervall_einheit, intervall_wert, intervall_rhythmus,
          warnung_tage_vorher, sicherheitsrelevant, quittierung_erforderlich, notizen, hinweis, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        mandantId,
        data.name.trim(),
        data.kategorie ?? 'sonstiges',
        data.typ,
        data.intervall_einheit ?? null,
        data.intervall_wert ?? null,
        normalizeIntervallRhythmus(data.intervall_rhythmus),
        data.warnung_tage_vorher ?? 30,
        data.sicherheitsrelevant ? 1 : 0,
        data.quittierung_erforderlich ? 1 : 0,
        data.notizen ?? null,
        data.hinweis ?? null,
        sortOrder
      )
      .run()
    return getFaelligkeitVorlage(db, mandantId, id)
  } catch (error) {
    console.error('Error createFaelligkeitVorlage:', error)
    return null
  }
}

export async function updateFaelligkeitVorlage(
  db: D1Database,
  mandantId: string,
  id: string,
  updates: Partial<{
    name: string
    kategorie: FaelligkeitKategorie
    typ: FaelligkeitTyp
    intervall_einheit: FaelligkeitIntervallEinheit | null
    intervall_wert: number | null
    intervall_rhythmus: FaelligkeitIntervallRhythmus | null
    warnung_tage_vorher: number
    sicherheitsrelevant: boolean
    quittierung_erforderlich: boolean
    notizen: string | null
    hinweis: string | null
    sort_order: number
  }>
): Promise<FaelligkeitVorlage | null> {
  try {
    const existing = await getFaelligkeitVorlage(db, mandantId, id)
    if (!existing) return null

    const fields: string[] = []
    const values: unknown[] = []
    const set = (col: string, val: unknown) => {
      fields.push(`${col} = ?`)
      values.push(val)
    }

    if (updates.name !== undefined) set('name', updates.name.trim())
    if (updates.kategorie !== undefined) set('kategorie', updates.kategorie)
    if (updates.typ !== undefined) set('typ', updates.typ)
    if (updates.intervall_einheit !== undefined) set('intervall_einheit', updates.intervall_einheit)
    if (updates.intervall_wert !== undefined) set('intervall_wert', updates.intervall_wert)
    if (updates.intervall_rhythmus !== undefined) {
      set('intervall_rhythmus', normalizeIntervallRhythmus(updates.intervall_rhythmus))
    }
    if (updates.warnung_tage_vorher !== undefined) {
      set('warnung_tage_vorher', updates.warnung_tage_vorher)
    }
    if (updates.sicherheitsrelevant !== undefined) {
      set('sicherheitsrelevant', updates.sicherheitsrelevant ? 1 : 0)
    }
    if (updates.quittierung_erforderlich !== undefined) {
      set('quittierung_erforderlich', updates.quittierung_erforderlich ? 1 : 0)
    }
    if (updates.notizen !== undefined) set('notizen', updates.notizen)
    if (updates.hinweis !== undefined) set('hinweis', updates.hinweis)
    if (updates.sort_order !== undefined) set('sort_order', updates.sort_order)

    if (fields.length === 0) return existing
    values.push(id, mandantId)
    await db
      .prepare(`UPDATE faelligkeit_vorlagen SET ${fields.join(', ')} WHERE id = ? AND mandant_id = ?`)
      .bind(...values)
      .run()
    return getFaelligkeitVorlage(db, mandantId, id)
  } catch (error) {
    console.error('Error updateFaelligkeitVorlage:', error)
    return null
  }
}

export async function deleteFaelligkeitVorlage(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<boolean> {
  try {
    const r = await db
      .prepare('DELETE FROM faelligkeit_vorlagen WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    return r.success && (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleteFaelligkeitVorlage:', error)
    return false
  }
}
