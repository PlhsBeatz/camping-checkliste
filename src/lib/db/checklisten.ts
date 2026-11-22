/**
 * Checklisten (Tools)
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

export async function getChecklistenFullTree(db: D1Database): Promise<ChecklisteMitStruktur[]> {
  try {
    const lists = await db
      .prepare('SELECT * FROM checklisten ORDER BY reihenfolge ASC, titel ASC')
      .all<Checkliste>()
    const rows = lists.results || []
    if (rows.length === 0) return []

    const ids = rows.map(r => r.id)
    const ph = ids.map(() => '?').join(',')

    const catsRes = await db
      .prepare(
        `SELECT * FROM checklisten_kategorien WHERE checklist_id IN (${ph}) ORDER BY checklist_id, reihenfolge ASC, titel ASC`
      )
      .bind(...ids)
      .all<ChecklisteKategorie>()
    const allCats = catsRes.results || []

    const entsRes = await db
      .prepare(
        `SELECT * FROM checklisten_eintraege WHERE checklist_id IN (${ph}) ORDER BY checklist_id, kategorie_id, reihenfolge ASC`
      )
      .bind(...ids)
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
  db: D1Database
): Promise<{ id: string; titel: string; hub_anlass: ChecklisteHubAnlass; done: number; total: number }[]> {
  try {
    const [listsRes, countsRes] = await Promise.all([
      db
        .prepare('SELECT id, titel, hub_anlass FROM checklisten')
        .all<{ id: string; titel: string; hub_anlass: string | null }>(),
      db
        .prepare(
          `SELECT checklist_id,
                  COUNT(*) AS total,
                  SUM(CASE WHEN erledigt = 1 THEN 1 ELSE 0 END) AS done
           FROM checklisten_eintraege
           GROUP BY checklist_id`
        )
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
  checklistId: string
): Promise<ChecklisteMitStruktur | null> {
  try {
    const c = await db
      .prepare('SELECT * FROM checklisten WHERE id = ?')
      .bind(checklistId)
      .first<Checkliste>()
    if (!c) return null
    const mapped = mapChecklisteRow(c)

    const catsRes = await db
      .prepare(
        'SELECT * FROM checklisten_kategorien WHERE checklist_id = ? ORDER BY reihenfolge ASC, titel ASC'
      )
      .bind(checklistId)
      .all<ChecklisteKategorie>()
    const cats = catsRes.results || []

    const entsRes = await db
      .prepare(
        'SELECT * FROM checklisten_eintraege WHERE checklist_id = ? ORDER BY kategorie_id, reihenfolge ASC'
      )
      .bind(checklistId)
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
  titel: string,
  hubAnlass: ChecklisteHubAnlass = 'keine'
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const maxRow = await db
      .prepare('SELECT MAX(reihenfolge) as m FROM checklisten')
      .first<{ m: number | null }>()
    const reihenfolge = (maxRow?.m ?? -1) + 1
    await db
      .prepare(
        'INSERT INTO checklisten (id, titel, reihenfolge, hub_anlass) VALUES (?, ?, ?, ?)'
      )
      .bind(id, titel.trim(), reihenfolge, normalizeHubAnlass(hubAnlass))
      .run()
    return id
  } catch (error) {
    console.error('Error createCheckliste:', error)
    return null
  }
}

export async function updateCheckliste(
  db: D1Database,
  id: string,
  fields: { titel?: string; reihenfolge?: number; hub_anlass?: ChecklisteHubAnlass }
): Promise<boolean> {
  try {
    if (fields.titel !== undefined) {
      await db
        .prepare('UPDATE checklisten SET titel = ? WHERE id = ?')
        .bind(fields.titel.trim(), id)
        .run()
    }
    if (fields.reihenfolge !== undefined) {
      await db
        .prepare('UPDATE checklisten SET reihenfolge = ? WHERE id = ?')
        .bind(fields.reihenfolge, id)
        .run()
    }
    if (fields.hub_anlass !== undefined) {
      await db
        .prepare('UPDATE checklisten SET hub_anlass = ? WHERE id = ?')
        .bind(normalizeHubAnlass(fields.hub_anlass), id)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error updateCheckliste:', error)
    return false
  }
}

export async function deleteCheckliste(db: D1Database, id: string): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM checklisten WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleteCheckliste:', error)
    return false
  }
}

export async function reorderChecklisten(db: D1Database, orderedIds: string[]): Promise<boolean> {
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await db
        .prepare('UPDATE checklisten SET reihenfolge = ? WHERE id = ?')
        .bind(i, orderedIds[i])
        .run()
    }
    return true
  } catch (error) {
    console.error('Error reorderChecklisten:', error)
    return false
  }
}

export async function createChecklisteKategorie(
  db: D1Database,
  checklistId: string,
  titel: string
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const maxRow = await db
      .prepare(
        'SELECT MAX(reihenfolge) as m FROM checklisten_kategorien WHERE checklist_id = ?'
      )
      .bind(checklistId)
      .first<{ m: number | null }>()
    const reihenfolge = (maxRow?.m ?? -1) + 1
    await db
      .prepare(
        'INSERT INTO checklisten_kategorien (id, checklist_id, titel, reihenfolge) VALUES (?, ?, ?, ?)'
      )
      .bind(id, checklistId, titel.trim(), reihenfolge)
      .run()
    return id
  } catch (error) {
    console.error('Error createChecklisteKategorie:', error)
    return null
  }
}

export async function updateChecklisteKategorie(
  db: D1Database,
  checklistId: string,
  id: string,
  fields: { titel?: string; reihenfolge?: number }
): Promise<boolean> {
  try {
    const exists = await db
      .prepare(
        'SELECT 1 as x FROM checklisten_kategorien WHERE id = ? AND checklist_id = ? LIMIT 1'
      )
      .bind(id, checklistId)
      .first<{ x: number }>()
    if (!exists) return false
    if (fields.titel !== undefined) {
      await db
        .prepare(
          'UPDATE checklisten_kategorien SET titel = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(fields.titel.trim(), id, checklistId)
        .run()
    }
    if (fields.reihenfolge !== undefined) {
      await db
        .prepare(
          'UPDATE checklisten_kategorien SET reihenfolge = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(fields.reihenfolge, id, checklistId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error updateChecklisteKategorie:', error)
    return false
  }
}

export async function deleteChecklisteKategorie(
  db: D1Database,
  checklistId: string,
  id: string
): Promise<boolean> {
  try {
    const r = await db
      .prepare('DELETE FROM checklisten_kategorien WHERE id = ? AND checklist_id = ?')
      .bind(id, checklistId)
      .run()
    return r.success && (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleteChecklisteKategorie:', error)
    return false
  }
}

export async function reorderChecklisteKategorien(
  db: D1Database,
  checklistId: string,
  orderedIds: string[]
): Promise<boolean> {
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await db
        .prepare(
          'UPDATE checklisten_kategorien SET reihenfolge = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(i, orderedIds[i], checklistId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error reorderChecklisteKategorien:', error)
    return false
  }
}

export async function createChecklisteEintrag(
  db: D1Database,
  checklistId: string,
  kategorieId: string,
  text: string
): Promise<string | null> {
  try {
    const cat = await db
      .prepare('SELECT checklist_id FROM checklisten_kategorien WHERE id = ?')
      .bind(kategorieId)
      .first<{ checklist_id: string }>()
    if (!cat || cat.checklist_id !== checklistId) return null
    const id = crypto.randomUUID()
    const maxRow = await db
      .prepare(
        'SELECT MAX(reihenfolge) as m FROM checklisten_eintraege WHERE kategorie_id = ?'
      )
      .bind(kategorieId)
      .first<{ m: number | null }>()
    const reihenfolge = (maxRow?.m ?? -1) + 1
    await db
      .prepare(
        `INSERT INTO checklisten_eintraege (id, checklist_id, kategorie_id, text, reihenfolge, erledigt)
         VALUES (?, ?, ?, ?, ?, 0)`
      )
      .bind(id, checklistId, kategorieId, text.trim(), reihenfolge)
      .run()
    return id
  } catch (error) {
    console.error('Error createChecklisteEintrag:', error)
    return null
  }
}

export async function updateChecklisteEintrag(
  db: D1Database,
  checklistId: string,
  id: string,
  fields: { text?: string; kategorie_id?: string; reihenfolge?: number }
): Promise<boolean> {
  try {
    const row = await db
      .prepare('SELECT checklist_id, kategorie_id FROM checklisten_eintraege WHERE id = ?')
      .bind(id)
      .first<{ checklist_id: string; kategorie_id: string }>()
    if (!row || row.checklist_id !== checklistId) return false
    if (fields.text !== undefined) {
      await db
        .prepare('UPDATE checklisten_eintraege SET text = ? WHERE id = ? AND checklist_id = ?')
        .bind(fields.text.trim(), id, checklistId)
        .run()
    }
    if (fields.kategorie_id !== undefined) {
      const cat = await db
        .prepare('SELECT checklist_id FROM checklisten_kategorien WHERE id = ?')
        .bind(fields.kategorie_id)
        .first<{ checklist_id: string }>()
      if (!cat || cat.checklist_id !== checklistId) return false
      await db
        .prepare(
          'UPDATE checklisten_eintraege SET kategorie_id = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(fields.kategorie_id, id, checklistId)
        .run()
    }
    if (fields.reihenfolge !== undefined) {
      await db
        .prepare(
          'UPDATE checklisten_eintraege SET reihenfolge = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(fields.reihenfolge, id, checklistId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error updateChecklisteEintrag:', error)
    return false
  }
}

export async function deleteChecklisteEintrag(
  db: D1Database,
  checklistId: string,
  id: string
): Promise<boolean> {
  try {
    const r = await db
      .prepare('DELETE FROM checklisten_eintraege WHERE id = ? AND checklist_id = ?')
      .bind(id, checklistId)
      .run()
    return r.success
  } catch (error) {
    console.error('Error deleteChecklisteEintrag:', error)
    return false
  }
}

export async function reorderChecklisteEintraege(
  db: D1Database,
  checklistId: string,
  updates: { id: string; kategorie_id: string; reihenfolge: number }[]
): Promise<boolean> {
  try {
    for (const u of updates) {
      const row = await db
        .prepare('SELECT checklist_id FROM checklisten_eintraege WHERE id = ?')
        .bind(u.id)
        .first<{ checklist_id: string }>()
      if (!row || row.checklist_id !== checklistId) return false
      const cat = await db
        .prepare('SELECT checklist_id FROM checklisten_kategorien WHERE id = ?')
        .bind(u.kategorie_id)
        .first<{ checklist_id: string }>()
      if (!cat || cat.checklist_id !== checklistId) return false
    }
    for (const u of updates) {
      await db
        .prepare(
          `UPDATE checklisten_eintraege SET kategorie_id = ?, reihenfolge = ?
           WHERE id = ? AND checklist_id = ?`
        )
        .bind(u.kategorie_id, u.reihenfolge, u.id, checklistId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error reorderChecklisteEintraege:', error)
    return false
  }
}

export async function setChecklisteEintragErledigt(
  db: D1Database,
  checklistId: string,
  eintragId: string,
  erledigt: boolean
): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        `UPDATE checklisten_eintraege SET erledigt = ? WHERE id = ? AND checklist_id = ?`
      )
      .bind(erledigt ? 1 : 0, eintragId, checklistId)
      .run()
    return r.success && (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error setChecklisteEintragErledigt:', error)
    return false
  }
}

export async function resetChecklisteErledigt(db: D1Database, checklistId: string): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE checklisten_eintraege SET erledigt = 0 WHERE checklist_id = ?'
      )
      .bind(checklistId)
      .run()
    return true
  } catch (error) {
    console.error('Error resetChecklisteErledigt:', error)
    return false
  }
}
