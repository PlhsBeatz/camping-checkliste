/**
 * Checklisten (Tools)
 *
 * Mandantenfähig (#403): Jede Funktion bekommt das aktive Team (`mandantId`) und filtert jede
 * Abfrage danach – auch auf den Kind-Tabellen. Fremde IDs verhalten sich wie unbekannte.
 * Kind-Zeilen übernehmen `mandant_id` beim Anlegen vom Eltern-Datensatz.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { type ChecklisteHubAnlass, normalizeHubAnlass } from '../checkliste-hub-anlass'
import type {
  Checkliste,
  ChecklisteEintrag,
  ChecklisteKategorie,
  ChecklisteMitStruktur,
} from './types'

// --- Checklisten (Tools) ---

function rowErledigtToBool(v: number | boolean | undefined): boolean {
  return v === true || v === 1
}

/** D1-Zeile: SQLite liefert erledigt als 0/1 */
type ChecklisteEintragRow = Omit<ChecklisteEintrag, 'erledigt'> & { erledigt: number }

function mapEintragRow(e: ChecklisteEintragRow): ChecklisteEintrag {
  return {
    ...e,
    erledigt: rowErledigtToBool(e.erledigt),
  }
}

function mapChecklisteRow(row: Checkliste): Checkliste {
  return {
    ...row,
    hub_anlass: normalizeHubAnlass(row.hub_anlass),
  }
}

export async function getChecklistenFullTree(
  db: D1Database,
  mandantId: string
): Promise<ChecklisteMitStruktur[]> {
  try {
    const lists = await db
      .prepare('SELECT * FROM checklisten WHERE mandant_id = ? ORDER BY reihenfolge ASC, titel ASC')
      .bind(mandantId)
      .all<Checkliste>()
    const rows = lists.results || []
    if (rows.length === 0) return []

    const ids = rows.map(r => r.id)
    const ph = ids.map(() => '?').join(',')

    const catsRes = await db
      .prepare(
        `SELECT * FROM checklisten_kategorien WHERE mandant_id = ? AND checklist_id IN (${ph}) ORDER BY checklist_id, reihenfolge ASC, titel ASC`
      )
      .bind(mandantId, ...ids)
      .all<ChecklisteKategorie>()
    const allCats = catsRes.results || []

    const entsRes = await db
      .prepare(
        `SELECT * FROM checklisten_eintraege WHERE mandant_id = ? AND checklist_id IN (${ph}) ORDER BY checklist_id, kategorie_id, reihenfolge ASC`
      )
      .bind(mandantId, ...ids)
      .all<ChecklisteEintragRow>()
    const allEnts = (entsRes.results || []).map(e => mapEintragRow(e as ChecklisteEintragRow))

    const entsByKat = new Map<string, ChecklisteEintrag[]>()
    for (const e of allEnts) {
      const list = entsByKat.get(e.kategorie_id) ?? []
      list.push(e)
      entsByKat.set(e.kategorie_id, list)
    }

    const catsByList = new Map<string, ChecklisteKategorie[]>()
    for (const k of allCats) {
      const list = catsByList.get(k.checklist_id) ?? []
      list.push(k)
      catsByList.set(k.checklist_id, list)
    }

    return rows.map(c => {
      const list = mapChecklisteRow(c)
      return {
        ...list,
        kategorien: (catsByList.get(list.id) ?? []).map(kat => ({
          ...kat,
          eintraege: entsByKat.get(kat.id) ?? [],
        })),
      }
    })
  } catch (error) {
    console.error('Error getChecklistenFullTree:', error)
    return []
  }
}

/** Checklisten-Fortschritt für den Home-Hub – ohne Kategorien/Eintragstexte. */
export async function getChecklistenHubSummaries(
  db: D1Database,
  mandantId: string
): Promise<{ id: string; titel: string; hub_anlass: ChecklisteHubAnlass; done: number; total: number }[]> {
  try {
    const [listsRes, countsRes] = await Promise.all([
      db
        .prepare('SELECT id, titel, hub_anlass FROM checklisten WHERE mandant_id = ?')
        .bind(mandantId)
        .all<{ id: string; titel: string; hub_anlass: string | null }>(),
      db
        .prepare(
          `SELECT checklist_id,
                  COUNT(*) AS total,
                  SUM(CASE WHEN erledigt = 1 THEN 1 ELSE 0 END) AS done
           FROM checklisten_eintraege
           WHERE mandant_id = ?
           GROUP BY checklist_id`
        )
        .bind(mandantId)
        .all<{ checklist_id: string; total: number; done: number }>(),
    ])
    const counts = new Map<string, { total: number; done: number }>()
    for (const row of countsRes.results || []) {
      counts.set(String(row.checklist_id), {
        total: Number(row.total ?? 0),
        done: Number(row.done ?? 0),
      })
    }
    return (listsRes.results || []).map((row) => {
      const c = counts.get(String(row.id))
      return {
        id: String(row.id),
        titel: String(row.titel),
        hub_anlass: normalizeHubAnlass(row.hub_anlass),
        done: c?.done ?? 0,
        total: c?.total ?? 0,
      }
    })
  } catch (error) {
    console.error('Error getChecklistenHubSummaries:', error)
    return []
  }
}

export async function getChecklisteById(
  db: D1Database,
  mandantId: string,
  checklistId: string
): Promise<ChecklisteMitStruktur | null> {
  try {
    const c = await db
      .prepare('SELECT * FROM checklisten WHERE id = ? AND mandant_id = ?')
      .bind(checklistId, mandantId)
      .first<Checkliste>()
    if (!c) return null
    const mapped = mapChecklisteRow(c)

    const catsRes = await db
      .prepare(
        'SELECT * FROM checklisten_kategorien WHERE checklist_id = ? AND mandant_id = ? ORDER BY reihenfolge ASC, titel ASC'
      )
      .bind(checklistId, mandantId)
      .all<ChecklisteKategorie>()
    const cats = catsRes.results || []

    const entsRes = await db
      .prepare(
        'SELECT * FROM checklisten_eintraege WHERE checklist_id = ? AND mandant_id = ? ORDER BY kategorie_id, reihenfolge ASC'
      )
      .bind(checklistId, mandantId)
      .all<ChecklisteEintragRow>()
    const allEnts = (entsRes.results || []).map(e => mapEintragRow(e as ChecklisteEintragRow))

    const entsByKat = new Map<string, ChecklisteEintrag[]>()
    for (const e of allEnts) {
      const list = entsByKat.get(e.kategorie_id) ?? []
      list.push(e)
      entsByKat.set(e.kategorie_id, list)
    }

    return {
      ...mapped,
      kategorien: cats.map(kat => ({
        ...kat,
        eintraege: entsByKat.get(kat.id) ?? [],
      })),
    }
  } catch (error) {
    console.error('Error getChecklisteById:', error)
    return null
  }
}

export async function createCheckliste(
  db: D1Database,
  mandantId: string,
  titel: string,
  hubAnlass: ChecklisteHubAnlass = 'keine'
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const maxRow = await db
      .prepare('SELECT MAX(reihenfolge) as m FROM checklisten WHERE mandant_id = ?')
      .bind(mandantId)
      .first<{ m: number | null }>()
    const reihenfolge = (maxRow?.m ?? -1) + 1
    await db
      .prepare(
        'INSERT INTO checklisten (id, mandant_id, titel, reihenfolge, hub_anlass) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(id, mandantId, titel.trim(), reihenfolge, normalizeHubAnlass(hubAnlass))
      .run()
    return id
  } catch (error) {
    console.error('Error createCheckliste:', error)
    return null
  }
}

/*
 * Schreibende Funktionen: `false`/`null` = Checkliste (bzw. Kategorie/Eintrag) im Team nicht gefunden
 * → die Route antwortet 404. DB-Fehler werden nicht verschluckt, sondern landen als 500 in `withAuth`.
 */

/** Gehört die Checkliste zum Team? */
async function checklisteImTeam(db: D1Database, mandantId: string, checklistId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM checklisten WHERE id = ? AND mandant_id = ?')
    .bind(checklistId, mandantId)
    .first<{ x: number }>()
  return !!row
}

/** Gehört die Kategorie zur Checkliste im Team? */
async function kategorieInCheckliste(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  kategorieId: string
): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM checklisten_kategorien WHERE id = ? AND checklist_id = ? AND mandant_id = ?')
    .bind(kategorieId, checklistId, mandantId)
    .first<{ x: number }>()
  return !!row
}

export async function updateCheckliste(
  db: D1Database,
  mandantId: string,
  id: string,
  fields: { titel?: string; reihenfolge?: number; hub_anlass?: ChecklisteHubAnlass }
): Promise<boolean> {
  const sets: string[] = []
  const values: (string | number)[] = []
  if (fields.titel !== undefined) {
    sets.push('titel = ?')
    values.push(fields.titel.trim())
  }
  if (fields.reihenfolge !== undefined) {
    sets.push('reihenfolge = ?')
    values.push(fields.reihenfolge)
  }
  if (fields.hub_anlass !== undefined) {
    sets.push('hub_anlass = ?')
    values.push(normalizeHubAnlass(fields.hub_anlass))
  }
  if (sets.length === 0) return checklisteImTeam(db, mandantId, id)
  const r = await db
    .prepare(`UPDATE checklisten SET ${sets.join(', ')} WHERE id = ? AND mandant_id = ?`)
    .bind(...values, id, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

export async function deleteCheckliste(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  const r = await db
    .prepare('DELETE FROM checklisten WHERE id = ? AND mandant_id = ?')
    .bind(id, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

/** Reihenfolge der Checklisten; IDs anderer Teams werden übergangen */
export async function reorderChecklisten(
  db: D1Database,
  mandantId: string,
  orderedIds: string[]
): Promise<boolean> {
  await db.batch(
    orderedIds.map((id, i) =>
      db.prepare('UPDATE checklisten SET reihenfolge = ? WHERE id = ? AND mandant_id = ?').bind(i, id, mandantId)
    )
  )
  return true
}

export async function createChecklisteKategorie(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  titel: string
): Promise<string | null> {
  const id = crypto.randomUUID()
  // Legt nur an, wenn die Checkliste zum Team gehört; mandant_id kommt vom Eltern-Datensatz
  const r = await db
    .prepare(
      `INSERT INTO checklisten_kategorien (id, checklist_id, titel, reihenfolge, mandant_id)
       SELECT ?, c.id, ?,
              COALESCE((SELECT MAX(k.reihenfolge) FROM checklisten_kategorien k
                        WHERE k.checklist_id = c.id AND k.mandant_id = c.mandant_id), -1) + 1,
              c.mandant_id
       FROM checklisten c WHERE c.id = ? AND c.mandant_id = ?`
    )
    .bind(id, titel.trim(), checklistId, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0 ? id : null
}

export async function updateChecklisteKategorie(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  id: string,
  fields: { titel?: string; reihenfolge?: number }
): Promise<boolean> {
  const sets: string[] = []
  const values: (string | number)[] = []
  if (fields.titel !== undefined) {
    sets.push('titel = ?')
    values.push(fields.titel.trim())
  }
  if (fields.reihenfolge !== undefined) {
    sets.push('reihenfolge = ?')
    values.push(fields.reihenfolge)
  }
  if (sets.length === 0) return kategorieInCheckliste(db, mandantId, checklistId, id)
  const r = await db
    .prepare(
      `UPDATE checklisten_kategorien SET ${sets.join(', ')} WHERE id = ? AND checklist_id = ? AND mandant_id = ?`
    )
    .bind(...values, id, checklistId, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

export async function deleteChecklisteKategorie(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  id: string
): Promise<boolean> {
  const r = await db
    .prepare('DELETE FROM checklisten_kategorien WHERE id = ? AND checklist_id = ? AND mandant_id = ?')
    .bind(id, checklistId, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

export async function reorderChecklisteKategorien(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  orderedIds: string[]
): Promise<boolean> {
  if (!(await checklisteImTeam(db, mandantId, checklistId))) return false
  await db.batch(
    orderedIds.map((id, i) =>
      db
        .prepare(
          'UPDATE checklisten_kategorien SET reihenfolge = ? WHERE id = ? AND checklist_id = ? AND mandant_id = ?'
        )
        .bind(i, id, checklistId, mandantId)
    )
  )
  return true
}

export async function createChecklisteEintrag(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  kategorieId: string,
  text: string
): Promise<string | null> {
  const id = crypto.randomUUID()
  // Nur in eine Kategorie derselben Checkliste im Team; mandant_id kommt von der Kategorie
  const r = await db
    .prepare(
      `INSERT INTO checklisten_eintraege (id, checklist_id, kategorie_id, text, reihenfolge, erledigt, mandant_id)
       SELECT ?, k.checklist_id, k.id, ?,
              COALESCE((SELECT MAX(e.reihenfolge) FROM checklisten_eintraege e
                        WHERE e.kategorie_id = k.id AND e.mandant_id = k.mandant_id), -1) + 1,
              0, k.mandant_id
       FROM checklisten_kategorien k
       WHERE k.id = ? AND k.checklist_id = ? AND k.mandant_id = ?`
    )
    .bind(id, text.trim(), kategorieId, checklistId, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0 ? id : null
}

export async function updateChecklisteEintrag(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  id: string,
  fields: { text?: string; kategorie_id?: string; reihenfolge?: number }
): Promise<boolean> {
  if (
    fields.kategorie_id !== undefined &&
    !(await kategorieInCheckliste(db, mandantId, checklistId, fields.kategorie_id))
  ) {
    return false
  }
  const sets: string[] = []
  const values: (string | number)[] = []
  if (fields.text !== undefined) {
    sets.push('text = ?')
    values.push(fields.text.trim())
  }
  if (fields.kategorie_id !== undefined) {
    sets.push('kategorie_id = ?')
    values.push(fields.kategorie_id)
  }
  if (fields.reihenfolge !== undefined) {
    sets.push('reihenfolge = ?')
    values.push(fields.reihenfolge)
  }
  if (sets.length === 0) return false
  const r = await db
    .prepare(
      `UPDATE checklisten_eintraege SET ${sets.join(', ')} WHERE id = ? AND checklist_id = ? AND mandant_id = ?`
    )
    .bind(...values, id, checklistId, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

export async function deleteChecklisteEintrag(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  id: string
): Promise<boolean> {
  const r = await db
    .prepare('DELETE FROM checklisten_eintraege WHERE id = ? AND checklist_id = ? AND mandant_id = ?')
    .bind(id, checklistId, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

/** Einträge umsortieren/verschieben – alles oder nichts, nur innerhalb der Checkliste im Team */
export async function reorderChecklisteEintraege(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  updates: { id: string; kategorie_id: string; reihenfolge: number }[]
): Promise<boolean> {
  const eintragIds = [...new Set(updates.map((u) => u.id))]
  const kategorieIds = [...new Set(updates.map((u) => u.kategorie_id))]
  const [eintraege, kategorien] = await db.batch<{ id: string }>([
    db
      .prepare(
        `SELECT id FROM checklisten_eintraege
         WHERE checklist_id = ? AND mandant_id = ? AND id IN (${eintragIds.map(() => '?').join(',')})`
      )
      .bind(checklistId, mandantId, ...eintragIds),
    db
      .prepare(
        `SELECT id FROM checklisten_kategorien
         WHERE checklist_id = ? AND mandant_id = ? AND id IN (${kategorieIds.map(() => '?').join(',')})`
      )
      .bind(checklistId, mandantId, ...kategorieIds),
  ])
  if ((eintraege?.results?.length ?? 0) !== eintragIds.length) return false
  if ((kategorien?.results?.length ?? 0) !== kategorieIds.length) return false
  await db.batch(
    updates.map((u) =>
      db
        .prepare(
          `UPDATE checklisten_eintraege SET kategorie_id = ?, reihenfolge = ?
           WHERE id = ? AND checklist_id = ? AND mandant_id = ?`
        )
        .bind(u.kategorie_id, u.reihenfolge, u.id, checklistId, mandantId)
    )
  )
  return true
}

export async function setChecklisteEintragErledigt(
  db: D1Database,
  mandantId: string,
  checklistId: string,
  eintragId: string,
  erledigt: boolean
): Promise<boolean> {
  const r = await db
    .prepare('UPDATE checklisten_eintraege SET erledigt = ? WHERE id = ? AND checklist_id = ? AND mandant_id = ?')
    .bind(erledigt ? 1 : 0, eintragId, checklistId, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

export async function resetChecklisteErledigt(
  db: D1Database,
  mandantId: string,
  checklistId: string
): Promise<boolean> {
  if (!(await checklisteImTeam(db, mandantId, checklistId))) return false
  await db
    .prepare('UPDATE checklisten_eintraege SET erledigt = 0 WHERE checklist_id = ? AND mandant_id = ?')
    .bind(checklistId, mandantId)
    .run()
  return true
}
