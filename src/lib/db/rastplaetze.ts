/**
 * Rastplätze
 */

import type { D1Database } from '@cloudflare/workers-types'
import { germanRegionName } from '../place-value-normalize'
import { normalisiereLand } from '../laender'
import type { Rastplatz, RastplatzBewertung, RastplatzKategorie } from './types'

// --- Rastplätze ---

function mapRastplatzRow(row: Record<string, unknown>): Rastplatz {
  let merkmale: string[] = []
  if (row.merkmale) {
    try {
      merkmale = JSON.parse(String(row.merkmale))
    } catch {
      merkmale = []
    }
  }
  return {
    id: String(row.id),
    name: String(row.name),
    bewertung: String(row.bewertung) as RastplatzBewertung,
    kategorie: String(row.kategorie) as RastplatzKategorie,
    merkmale,
    bemerkungen: row.bemerkungen != null ? String(row.bemerkungen) : null,
    adresse: row.adresse != null ? String(row.adresse) : null,
    ort: row.ort != null ? String(row.ort) : null,
    // Google liefert teils englische Ländernamen (Germany) – Anzeige immer deutsch
    land: row.land != null ? String(row.land) : null,
    bundesland: germanRegionName(row.bundesland != null ? String(row.bundesland) : null),
    lat: Number(row.lat),
    lng: Number(row.lng),
    google_place_id: row.google_place_id != null ? String(row.google_place_id) : null,
    entdeckt_urlaub_id:
      row.entdeckt_urlaub_id != null ? String(row.entdeckt_urlaub_id) : null,
    entdeckt_am: row.entdeckt_am != null ? String(row.entdeckt_am) : null,
    is_archived: !!(row.is_archived ?? 0),
    created_at: String(row.created_at || ''),
    updated_at: row.updated_at != null ? String(row.updated_at) : undefined,
  }
}

export async function getRastplaetze(
  db: D1Database,
  mandantId: string,
  options?: { includeArchived?: boolean }
): Promise<Rastplatz[]> {
  try {
    const includeArchived = options?.includeArchived ?? false
    const query = `SELECT * FROM rastplaetze WHERE mandant_id = ?${includeArchived ? '' : ' AND is_archived = 0'}
       ORDER BY land, ort, name`
    const result = await db.prepare(query).bind(mandantId).all<Record<string, unknown>>()
    return (result.results || []).map((row) => mapRastplatzRow(row))
  } catch (error) {
    console.error('Error fetching rastplaetze:', error)
    return []
  }
}

/** Hub-Travel-Nav: nur Koordinaten/Bewertung, ohne Bemerkungen und Merkmale. */
export async function getRastplaetzeForHub(db: D1Database, mandantId: string): Promise<Rastplatz[]> {
  try {
    const result = await db
      .prepare(
        `SELECT id, name, bewertung, lat, lng, google_place_id
         FROM rastplaetze WHERE mandant_id = ? AND is_archived = 0`
      )
      .bind(mandantId)
      .all<Record<string, unknown>>()
    return (result.results || []).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      bewertung: String(row.bewertung) as Rastplatz['bewertung'],
      kategorie: 'sonstiges' as Rastplatz['kategorie'],
      merkmale: [],
      bemerkungen: null,
      adresse: null,
      ort: null,
      land: null,
      bundesland: null,
      lat: Number(row.lat),
      lng: Number(row.lng),
      google_place_id: row.google_place_id != null ? String(row.google_place_id) : null,
      entdeckt_urlaub_id: null,
      entdeckt_am: null,
      is_archived: false,
      created_at: '',
    }))
  } catch (error) {
    console.error('Error fetching rastplaetze for hub:', error)
    return []
  }
}

export async function getRastplatzById(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<Rastplatz | null> {
  try {
    const row = await db
      .prepare('SELECT * FROM rastplaetze WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .first<Record<string, unknown>>()
    if (!row) return null
    return mapRastplatzRow(row)
  } catch (error) {
    console.error('Error fetching rastplatz by id:', error)
    return null
  }
}

export async function createRastplatz(
  db: D1Database,
  mandantId: string,
  data: {
    name: string
    bewertung: RastplatzBewertung
    kategorie: RastplatzKategorie
    merkmale?: string[]
    bemerkungen?: string | null
    adresse?: string | null
    ort?: string | null
    land?: string | null
    bundesland?: string | null
    lat: number
    lng: number
    google_place_id?: string | null
    entdeckt_urlaub_id?: string | null
    entdeckt_am?: string | null
  }
): Promise<Rastplatz | null> {
  try {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await db
      .prepare(
        `INSERT INTO rastplaetze
         (id, name, bewertung, kategorie, merkmale, bemerkungen, adresse, ort, land, bundesland,
          lat, lng, google_place_id, entdeckt_urlaub_id, entdeckt_am, created_at, updated_at, mandant_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13,
                 -- Fundort-Urlaub nur aus dem eigenen Team
                 (SELECT id FROM urlaube WHERE id = ?14 AND mandant_id = ?18), ?15, ?16, ?17, ?18)`
      )
      .bind(
        id,
        data.name,
        data.bewertung,
        data.kategorie,
        JSON.stringify(data.merkmale ?? []),
        data.bemerkungen ?? null,
        data.adresse ?? null,
        data.ort ?? null,
        normalisiereLand(data.land),
        data.bundesland ?? null,
        data.lat,
        data.lng,
        data.google_place_id ?? null,
        data.entdeckt_urlaub_id ?? null,
        data.entdeckt_am ?? now,
        now,
        now,
        mandantId
      )
      .run()
    return getRastplatzById(db, mandantId, id)
  } catch (error) {
    console.error('Error creating rastplatz:', error)
    return null
  }
}

/** Aktualisiert einen Rastplatz des Teams; `null`, wenn er nicht zum Team gehört */
export async function updateRastplatz(
  db: D1Database,
  mandantId: string,
  id: string,
  updates: Partial<{
    name: string
    bewertung: RastplatzBewertung
    kategorie: RastplatzKategorie
    merkmale: string[]
    bemerkungen: string | null
    adresse: string | null
    ort: string | null
    land: string | null
    bundesland: string | null
    lat: number
    lng: number
    google_place_id: string | null
    is_archived: boolean
  }>
): Promise<Rastplatz | null> {
  try {
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.name !== undefined) {
      fields.push('name = ?')
      values.push(updates.name)
    }
    if (updates.bewertung !== undefined) {
      fields.push('bewertung = ?')
      values.push(updates.bewertung)
    }
    if (updates.kategorie !== undefined) {
      fields.push('kategorie = ?')
      values.push(updates.kategorie)
    }
    if (updates.merkmale !== undefined) {
      fields.push('merkmale = ?')
      values.push(JSON.stringify(updates.merkmale))
    }
    if (updates.bemerkungen !== undefined) {
      fields.push('bemerkungen = ?')
      values.push(updates.bemerkungen)
    }
    if (updates.adresse !== undefined) {
      fields.push('adresse = ?')
      values.push(updates.adresse)
    }
    if (updates.ort !== undefined) {
      fields.push('ort = ?')
      values.push(updates.ort)
    }
    if (updates.land !== undefined) {
      fields.push('land = ?')
      values.push(normalisiereLand(updates.land))
    }
    if (updates.bundesland !== undefined) {
      fields.push('bundesland = ?')
      values.push(updates.bundesland)
    }
    if (updates.lat !== undefined) {
      fields.push('lat = ?')
      values.push(updates.lat)
    }
    if (updates.lng !== undefined) {
      fields.push('lng = ?')
      values.push(updates.lng)
    }
    if (updates.google_place_id !== undefined) {
      fields.push('google_place_id = ?')
      values.push(updates.google_place_id)
    }
    if (updates.is_archived !== undefined) {
      fields.push('is_archived = ?')
      values.push(updates.is_archived ? 1 : 0)
    }

    if (fields.length === 0) return getRastplatzById(db, mandantId, id)

    fields.push("updated_at = datetime('now')")
    values.push(id, mandantId)

    const r = await db
      .prepare(`UPDATE rastplaetze SET ${fields.join(', ')} WHERE id = ? AND mandant_id = ?`)
      .bind(...values)
      .run()
    if ((r.meta?.changes ?? 0) === 0) return null
    return getRastplatzById(db, mandantId, id)
  } catch (error) {
    console.error('Error updating rastplatz:', error)
    return null
  }
}

export async function archiveRastplatz(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  const updated = await updateRastplatz(db, mandantId, id, { is_archived: true })
  return updated != null
}

export async function deleteRastplatz(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    const r = await db.prepare('DELETE FROM rastplaetze WHERE id = ? AND mandant_id = ?').bind(id, mandantId).run()
    return r.success && (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting rastplatz:', error)
    return false
  }
}
