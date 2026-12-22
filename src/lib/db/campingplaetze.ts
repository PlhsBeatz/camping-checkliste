/**
 * Campingplätze, Fotos und Aufenthalte (Urlaub ↔ Platz)
 */

import type { D1Database } from '@cloudflare/workers-types'
import { normalisiereLand } from '@/lib/laender'
import { recalculateOptimierungFaelligkeitenFuerUrlaub } from './optimierungen'
import type {
  Campingplatz,
  CampingplatzFoto,
  CampingplatzTyp,
  UrlaubCampingplatz,
  VacationCampingStay,
} from './types'

/** Rang aus `getPlaetzeDerUrlaube`: kleinster Wert braucht am ehesten Aufmerksamkeit */
const STATUS_NACH_RANG = ['storniert', null, 'angefragt', 'gebucht', 'bezahlt'] as const

function mapCampingplatzRow(row: Record<string, unknown>): Campingplatz {
  return {
    id: String(row.id),
    name: String(row.name),
    land: String(row.land),
    bundesland: row.bundesland != null ? String(row.bundesland) : null,
    ort: String(row.ort),
    webseite: row.webseite != null ? String(row.webseite) : null,
    video_link: row.video_link != null ? String(row.video_link) : null,
    platz_typ: String(row.platz_typ) as CampingplatzTyp,
    pros: row.pros ? JSON.parse(String(row.pros)) : [],
    cons: row.cons ? JSON.parse(String(row.cons)) : [],
    adresse: row.adresse != null ? String(row.adresse) : null,
    lat: row.lat != null ? Number(row.lat) : null,
    lng: row.lng != null ? Number(row.lng) : null,
    photo_name: row.photo_name != null ? String(row.photo_name) : null,
    is_archived: !!(row.is_archived ?? 0),
    aufwunschliste:
      row.aufwunschliste === undefined || row.aufwunschliste === null
        ? true
        : !!(row.aufwunschliste ?? 0),
    top_favorit: !!(row.top_favorit ?? 0),
    platzplan_url: row.platzplan_url != null ? String(row.platzplan_url) : null,
    platzplan_url_vorlage:
      row.platzplan_url_vorlage != null ? String(row.platzplan_url_vorlage) : null,
    platzplan_hinweis:
      row.platzplan_hinweis != null ? String(row.platzplan_hinweis) : null,
    google_place_id: row.google_place_id != null ? String(row.google_place_id) : null,
    telefon: row.telefon != null ? String(row.telefon) : null,
    oeffnungszeiten: row.oeffnungszeiten != null ? String(row.oeffnungszeiten) : null,
    daten_geprueft_am:
      row.daten_geprueft_am != null && String(row.daten_geprueft_am).trim() !== ''
        ? String(row.daten_geprueft_am)
        : null,
    created_at: String(row.created_at || ''),
    updated_at: row.updated_at != null ? String(row.updated_at) : undefined,
    cover_foto_id:
      row.cover_foto_id != null && String(row.cover_foto_id) !== ''
        ? String(row.cover_foto_id)
        : null,
    cover_r2_object_key:
      row.cover_r2_object_key != null && String(row.cover_r2_object_key) !== ''
        ? String(row.cover_r2_object_key)
        : null,
    cover_google_photo_name:
      row.cover_google_photo_name != null && String(row.cover_google_photo_name) !== ''
        ? String(row.cover_google_photo_name)
        : null,
  }
}

function mapCampingplatzFotoRow(row: Record<string, unknown>): CampingplatzFoto {
  return {
    id: String(row.id),
    campingplatz_id: String(row.campingplatz_id),
    sort_index: Number(row.sort_index ?? 0),
    is_cover: !!(row.is_cover ?? 0),
    source: row.source === 'upload' ? 'upload' : 'google',
    google_photo_name: row.google_photo_name != null ? String(row.google_photo_name) : null,
    r2_object_key: row.r2_object_key != null ? String(row.r2_object_key) : null,
    content_type: row.content_type != null ? String(row.content_type) : 'image/jpeg',
    google_attributions_json:
      row.google_attributions_json != null ? String(row.google_attributions_json) : null,
    created_at: String(row.created_at || ''),
  }
}

// --- Campingplätze & Routen-Cache ---

/** Alle (nicht archivierten) Campingplätze abrufen, optional inkl. Archiv */
export async function getCampingplaetze(
  db: D1Database,
  mandantId: string,
  options?: { includeArchived?: boolean }
): Promise<Campingplatz[]> {
  try {
    const includeArchived = options?.includeArchived ?? false
    const query = `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name
         FROM campingplaetze c
         LEFT JOIN campingplatz_fotos cf
           ON cf.campingplatz_id = c.id AND cf.is_cover = 1 AND cf.mandant_id = c.mandant_id
         WHERE c.mandant_id = ?${includeArchived ? '' : ' AND c.is_archived = 0'}
         ORDER BY c.land, c.bundesland, c.ort, c.name`
    const result = await db.prepare(query).bind(mandantId).all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((row) => mapCampingplatzRow(row))
  } catch (error) {
    console.error('Error fetching campingplaetze:', error)
    return []
  }
}

/** Anzahl Urlaube je Campingplatz (DISTINCT urlaub_id), inkl. beliebiger Zuordnungen */
export async function getUrlaubCountByCampingplatzIds(
  db: D1Database,
  mandantId: string,
  ids: string[]
): Promise<Record<string, number>> {
  if (ids.length === 0) return {}
  try {
    const placeholders = ids.map(() => '?').join(',')
    const result = await db
      .prepare(
        `SELECT uc.campingplatz_id AS id, COUNT(DISTINCT uc.urlaub_id) AS c
         FROM urlaub_campingplaetze uc
         INNER JOIN urlaube u ON u.id = uc.urlaub_id AND u.mandant_id = uc.mandant_id
         WHERE uc.mandant_id = ? AND uc.campingplatz_id IN (${placeholders})
         GROUP BY uc.campingplatz_id`
      )
      .bind(mandantId, ...ids)
      .all<{ id: string; c: number }>()
    const map: Record<string, number> = {}
    for (const row of result.results || []) {
      map[row.id] = row.c
    }
    return map
  } catch (error) {
    console.error('Error counting urlaube per campingplatz:', error)
    return {}
  }
}

export async function getUrlaubCountForCampingplatz(
  db: D1Database,
  mandantId: string,
  campingplatzId: string
): Promise<number> {
  try {
    const row = await db
      .prepare(
        `SELECT COUNT(DISTINCT uc.urlaub_id) AS c
         FROM urlaub_campingplaetze uc
         INNER JOIN urlaube u ON u.id = uc.urlaub_id AND u.mandant_id = uc.mandant_id
         WHERE uc.campingplatz_id = ? AND uc.mandant_id = ?`
      )
      .bind(campingplatzId, mandantId)
      .first<{ c: number }>()
    return row?.c ?? 0
  } catch (error) {
    console.error('Error counting urlaube for campingplatz:', error)
    return 0
  }
}

export async function getCampingplatzById(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<Campingplatz | null> {
  try {
    const row = await db
      .prepare(
        `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name
         FROM campingplaetze c
         LEFT JOIN campingplatz_fotos cf
           ON cf.campingplatz_id = c.id AND cf.is_cover = 1 AND cf.mandant_id = c.mandant_id
         WHERE c.id = ? AND c.mandant_id = ?`
      )
      .bind(id, mandantId)
      .first<Record<string, unknown>>()
    if (!row) return null
    return mapCampingplatzRow(row)
  } catch (error) {
    console.error('Error fetching campingplatz by id:', error)
    return null
  }
}

export async function getCampingplatzFotos(
  db: D1Database,
  mandantId: string,
  campingplatzId: string
): Promise<CampingplatzFoto[]> {
  try {
    const result = await db
      .prepare(
        `SELECT * FROM campingplatz_fotos WHERE campingplatz_id = ? AND mandant_id = ?
         ORDER BY sort_index ASC, created_at ASC`
      )
      .bind(campingplatzId, mandantId)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((row) => mapCampingplatzFotoRow(row))
  } catch (error) {
    console.error('Error fetching campingplatz fotos:', error)
    return []
  }
}

export async function getCampingplatzFotoById(
  db: D1Database,
  mandantId: string,
  fotoId: string
): Promise<CampingplatzFoto | null> {
  try {
    const row = await db
      .prepare('SELECT * FROM campingplatz_fotos WHERE id = ? AND mandant_id = ?')
      .bind(fotoId, mandantId)
      .first<Record<string, unknown>>()
    if (!row) return null
    return mapCampingplatzFotoRow(row)
  } catch (error) {
    console.error('Error fetching campingplatz foto:', error)
    return null
  }
}

export async function listCampingplatzFotosWithR2Keys(
  db: D1Database,
  mandantId: string
): Promise<CampingplatzFoto[]> {
  try {
    const result = await db
      .prepare(
        `SELECT * FROM campingplatz_fotos
         WHERE mandant_id = ? AND r2_object_key IS NOT NULL AND length(trim(r2_object_key)) > 0`
      )
      .bind(mandantId)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((row) => mapCampingplatzFotoRow(row))
  } catch (error) {
    console.error('Error listing campingplatz fotos with R2:', error)
    return []
  }
}

export async function syncCampingplatzPhotoNameFromCover(
  db: D1Database,
  mandantId: string,
  campingplatzId: string
): Promise<void> {
  try {
    await db
      .prepare(
        `UPDATE campingplaetze SET
           photo_name = (SELECT google_photo_name FROM campingplatz_fotos
                         WHERE campingplatz_id = ?1 AND mandant_id = ?2 AND is_cover = 1 LIMIT 1),
           updated_at = datetime('now')
         WHERE id = ?1 AND mandant_id = ?2`
      )
      .bind(campingplatzId, mandantId)
      .run()
  } catch (error) {
    console.error('Error syncing photo_name from cover:', error)
  }
}

export async function createCampingplatzFoto(
  db: D1Database,
  mandantId: string,
  opts: {
    campingplatz_id: string
    source: 'google' | 'upload'
    google_photo_name?: string | null
    google_attributions?: string[] | null
    r2_object_key?: string | null
    content_type?: string
    /** Wenn true, wird dieses Foto zum Cover (andere Cover werden zurückgesetzt). */
    setAsCover?: boolean
  }
): Promise<CampingplatzFoto | null> {
  try {
    // Nur zu einem Platz des Teams; zählt zugleich die vorhandenen Fotos
    const countRow = await db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM campingplatz_fotos WHERE campingplatz_id = c.id AND mandant_id = c.mandant_id) AS n
         FROM campingplaetze c WHERE c.id = ? AND c.mandant_id = ?`
      )
      .bind(opts.campingplatz_id, mandantId)
      .first<{ n: number }>()
    if (!countRow) return null
    const n = Number(countRow.n ?? 0)
    const makeCover = opts.setAsCover === true || n === 0

    if (makeCover) {
      await db
        .prepare(
          `UPDATE campingplatz_fotos SET is_cover = 0 WHERE campingplatz_id = ? AND mandant_id = ?`
        )
        .bind(opts.campingplatz_id, mandantId)
        .run()
    }

    const id = crypto.randomUUID()
    const sortIndex = n
    const attrsJson =
      opts.google_attributions && opts.google_attributions.length
        ? JSON.stringify(opts.google_attributions)
        : null

    await db
      .prepare(
        `INSERT INTO campingplatz_fotos (
          id, campingplatz_id, sort_index, is_cover, source,
          google_photo_name, r2_object_key, content_type, google_attributions_json, mandant_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        opts.campingplatz_id,
        sortIndex,
        makeCover ? 1 : 0,
        opts.source,
        opts.google_photo_name ?? null,
        opts.r2_object_key ?? null,
        opts.content_type ?? 'image/jpeg',
        attrsJson,
        mandantId
      )
      .run()

    await syncCampingplatzPhotoNameFromCover(db, mandantId, opts.campingplatz_id)
    return getCampingplatzFotoById(db, mandantId, id)
  } catch (error) {
    console.error('Error creating campingplatz foto:', error)
    return null
  }
}

export async function updateCampingplatzFotoR2(
  db: D1Database,
  mandantId: string,
  fotoId: string,
  r2_object_key: string,
  content_type?: string
): Promise<CampingplatzFoto | null> {
  try {
    await db
      .prepare(
        `UPDATE campingplatz_fotos SET r2_object_key = ?,
         content_type = COALESCE(?, content_type)
         WHERE id = ? AND mandant_id = ?`
      )
      .bind(r2_object_key, content_type ?? null, fotoId, mandantId)
      .run()
    return getCampingplatzFotoById(db, mandantId, fotoId)
  } catch (error) {
    console.error('Error updating campingplatz foto r2:', error)
    return null
  }
}

export async function setCampingplatzCoverFoto(
  db: D1Database,
  mandantId: string,
  campingplatzId: string,
  fotoId: string
): Promise<boolean> {
  try {
    const exists = await db
      .prepare(
        `SELECT 1 FROM campingplatz_fotos WHERE id = ? AND campingplatz_id = ? AND mandant_id = ? LIMIT 1`
      )
      .bind(fotoId, campingplatzId, mandantId)
      .first()
    if (!exists) return false

    await db.batch([
      db
        .prepare(`UPDATE campingplatz_fotos SET is_cover = 0 WHERE campingplatz_id = ? AND mandant_id = ?`)
        .bind(campingplatzId, mandantId),
      db
        .prepare(`UPDATE campingplatz_fotos SET is_cover = 1 WHERE id = ? AND mandant_id = ?`)
        .bind(fotoId, mandantId),
    ])
    await syncCampingplatzPhotoNameFromCover(db, mandantId, campingplatzId)
    return true
  } catch (error) {
    console.error('Error setting cover foto:', error)
    return false
  }
}

export async function reorderCampingplatzFotos(
  db: D1Database,
  mandantId: string,
  campingplatzId: string,
  orderedIds: string[]
): Promise<boolean> {
  try {
    if (orderedIds.length === 0) return true
    await db.batch(
      orderedIds.map((fid, i) =>
        db
          .prepare(
            `UPDATE campingplatz_fotos SET sort_index = ?
             WHERE id = ? AND campingplatz_id = ? AND mandant_id = ?`
          )
          .bind(i, fid, campingplatzId, mandantId)
      )
    )
    return true
  } catch (error) {
    console.error('Error reordering campingplatz fotos:', error)
    return false
  }
}

export async function deleteCampingplatzFoto(
  db: D1Database,
  mandantId: string,
  campingplatzId: string,
  fotoId: string
): Promise<{ deleted: boolean; wasCover: boolean; r2_object_key: string | null }> {
  try {
    const row = await db
      .prepare(
        `SELECT is_cover, r2_object_key FROM campingplatz_fotos
         WHERE id = ? AND campingplatz_id = ? AND mandant_id = ?`
      )
      .bind(fotoId, campingplatzId, mandantId)
      .first<{ is_cover: number; r2_object_key: string | null }>()
    if (!row) return { deleted: false, wasCover: false, r2_object_key: null }

    const wasCover = !!(row.is_cover ?? 0)
    const r2Key = row.r2_object_key != null ? String(row.r2_object_key) : null

    await db.prepare('DELETE FROM campingplatz_fotos WHERE id = ? AND mandant_id = ?').bind(fotoId, mandantId).run()

    if (wasCover) {
      // Nächstes Foto (nach Reihenfolge) wird Cover
      await db
        .prepare(
          `UPDATE campingplatz_fotos SET is_cover = 1
           WHERE id = (SELECT id FROM campingplatz_fotos WHERE campingplatz_id = ?1 AND mandant_id = ?2
                       ORDER BY sort_index ASC, created_at ASC LIMIT 1)
             AND mandant_id = ?2`
        )
        .bind(campingplatzId, mandantId)
        .run()
    }

    await syncCampingplatzPhotoNameFromCover(db, mandantId, campingplatzId)
    return { deleted: true, wasCover, r2_object_key: r2Key }
  } catch (error) {
    console.error('Error deleting campingplatz foto:', error)
    return { deleted: false, wasCover: false, r2_object_key: null }
  }
}

export async function createCampingplatz(
  db: D1Database,
  mandantId: string,
  data: {
    name: string
    land: string
    bundesland?: string | null
    ort: string
    webseite?: string | null
    video_link?: string | null
    platz_typ: CampingplatzTyp
    pros?: string[]
    cons?: string[]
    adresse?: string | null
    lat?: number | null
    lng?: number | null
    photo_name?: string | null
    aufwunschliste?: boolean
    top_favorit?: boolean
    google_place_id?: string | null
    telefon?: string | null
    oeffnungszeiten?: string | null
    platzplan_url?: string | null
    platzplan_url_vorlage?: string | null
    platzplan_hinweis?: string | null
  }
): Promise<Campingplatz | null> {
  try {
    const id = crypto.randomUUID()
    const auf = data.aufwunschliste !== false ? 1 : 0
    const top = data.top_favorit ? 1 : 0
    await db
      .prepare(
        `INSERT INTO campingplaetze 
         (id, name, land, bundesland, ort, webseite, video_link, platz_typ, pros, cons, adresse, lat, lng, photo_name, aufwunschliste, top_favorit, google_place_id, telefon, oeffnungszeiten, platzplan_url, platzplan_url_vorlage, platzplan_hinweis, daten_geprueft_am, mandant_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`
      )
      .bind(
        id,
        data.name,
        normalisiereLand(data.land) ?? data.land,
        data.bundesland ?? null,
        data.ort,
        data.webseite ?? null,
        data.video_link ?? null,
        data.platz_typ,
        JSON.stringify(data.pros ?? []),
        JSON.stringify(data.cons ?? []),
        data.adresse ?? null,
        data.lat ?? null,
        data.lng ?? null,
        data.photo_name ?? null,
        auf,
        top,
        data.google_place_id ?? null,
        data.telefon ?? null,
        data.oeffnungszeiten ?? null,
        data.platzplan_url ?? null,
        data.platzplan_url_vorlage ?? null,
        data.platzplan_hinweis ?? null,
        mandantId
      )
      .run()
    return getCampingplatzById(db, mandantId, id)
  } catch (error) {
    console.error('Error creating campingplatz:', error)
    return null
  }
}

/** Aktualisiert einen Platz des Teams; `null`, wenn er nicht zum Team gehört */
export async function updateCampingplatz(
  db: D1Database,
  mandantId: string,
  id: string,
  updates: Partial<{
    name: string
    land: string
    bundesland: string | null
    ort: string
    webseite: string | null
    video_link: string | null
    platz_typ: CampingplatzTyp
    pros: string[]
    cons: string[]
    adresse: string | null
    lat: number | null
    lng: number | null
    photo_name: string | null
    is_archived: boolean
    aufwunschliste: boolean
    top_favorit: boolean
    platzplan_url: string | null
    platzplan_url_vorlage: string | null
    platzplan_hinweis: string | null
    google_place_id: string | null
    telefon: string | null
    oeffnungszeiten: string | null
  }>
): Promise<Campingplatz | null> {
  try {
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.name !== undefined) {
      fields.push('name = ?')
      values.push(updates.name)
    }
    if (updates.land !== undefined) {
      fields.push('land = ?')
      values.push(normalisiereLand(updates.land) ?? updates.land)
    }
    if (updates.bundesland !== undefined) {
      fields.push('bundesland = ?')
      values.push(updates.bundesland)
    }
    if (updates.ort !== undefined) {
      fields.push('ort = ?')
      values.push(updates.ort)
    }
    if (updates.webseite !== undefined) {
      fields.push('webseite = ?')
      values.push(updates.webseite)
    }
    if (updates.video_link !== undefined) {
      fields.push('video_link = ?')
      values.push(updates.video_link)
    }
    if (updates.platz_typ !== undefined) {
      fields.push('platz_typ = ?')
      values.push(updates.platz_typ)
    }
    if (updates.pros !== undefined) {
      fields.push('pros = ?')
      values.push(JSON.stringify(updates.pros ?? []))
    }
    if (updates.cons !== undefined) {
      fields.push('cons = ?')
      values.push(JSON.stringify(updates.cons ?? []))
    }
    if (updates.adresse !== undefined) {
      fields.push('adresse = ?')
      values.push(updates.adresse)
    }
    if (updates.lat !== undefined) {
      fields.push('lat = ?')
      values.push(updates.lat)
    }
    if (updates.lng !== undefined) {
      fields.push('lng = ?')
      values.push(updates.lng)
    }
    if (updates.photo_name !== undefined) {
      fields.push('photo_name = ?')
      values.push(updates.photo_name)
    }
    if (updates.is_archived !== undefined) {
      fields.push('is_archived = ?')
      values.push(updates.is_archived ? 1 : 0)
    }
    if (updates.aufwunschliste !== undefined) {
      fields.push('aufwunschliste = ?')
      values.push(updates.aufwunschliste ? 1 : 0)
    }
    if (updates.top_favorit !== undefined) {
      fields.push('top_favorit = ?')
      values.push(updates.top_favorit ? 1 : 0)
    }
    if (updates.platzplan_url !== undefined) {
      fields.push('platzplan_url = ?')
      values.push(updates.platzplan_url)
    }
    if (updates.platzplan_url_vorlage !== undefined) {
      fields.push('platzplan_url_vorlage = ?')
      values.push(updates.platzplan_url_vorlage)
    }
    if (updates.platzplan_hinweis !== undefined) {
      fields.push('platzplan_hinweis = ?')
      values.push(updates.platzplan_hinweis)
    }
    if (updates.google_place_id !== undefined) {
      fields.push('google_place_id = ?')
      values.push(updates.google_place_id)
    }
    if (updates.telefon !== undefined) {
      fields.push('telefon = ?')
      values.push(updates.telefon)
    }
    if (updates.oeffnungszeiten !== undefined) {
      fields.push('oeffnungszeiten = ?')
      values.push(updates.oeffnungszeiten)
    }

    if (fields.length === 0) {
      return getCampingplatzById(db, mandantId, id)
    }

    fields.push('updated_at = datetime(\'now\')')
    values.push(id, mandantId)

    const query = `UPDATE campingplaetze SET ${fields.join(', ')} WHERE id = ? AND mandant_id = ?`
    const r = await db.prepare(query).bind(...values).run()
    if ((r.meta?.changes ?? 0) === 0) return null
    return getCampingplatzById(db, mandantId, id)
  } catch (error) {
    console.error('Error updating campingplatz:', error)
    return null
  }
}

/** Löscht einen Platz des Teams; `false`, wenn er nicht (mehr) zum Team gehört */
export async function deleteCampingplatz(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    const r = await db.prepare('DELETE FROM campingplaetze WHERE id = ? AND mandant_id = ?').bind(id, mandantId).run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting campingplatz:', error)
    return false
  }
}

export async function archiveCampingplatz(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        'UPDATE campingplaetze SET is_archived = 1, updated_at = datetime(\'now\') WHERE id = ? AND mandant_id = ?'
      )
      .bind(id, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error archiving campingplatz:', error)
    return false
  }
}

// Verknüpfung Urlaube <-> Campingplätze
/**
 * Liefert die einem Urlaub zugeordneten Campingplätze – dedupliziert (jeder Platz nur einmal),
 * sortiert nach dem frühesten Aufenthaltsbeginn. Für Listen- und Kartendarstellung.
 */
export async function getCampingplaetzeForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<Campingplatz[]> {
  try {
    const result = await db
      .prepare(
        `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name,
         MIN(uc.start_datum) AS first_start,
         MIN(COALESCE(uc.sort_index, 999999)) AS min_sort
         FROM urlaub_campingplaetze uc
         JOIN campingplaetze c ON uc.campingplatz_id = c.id AND c.mandant_id = uc.mandant_id
         LEFT JOIN campingplatz_fotos cf
           ON cf.campingplatz_id = c.id AND cf.is_cover = 1 AND cf.mandant_id = c.mandant_id
         WHERE uc.urlaub_id = ? AND uc.mandant_id = ?
         GROUP BY c.id
         ORDER BY (first_start IS NULL), first_start, min_sort, c.land, c.bundesland, c.ort, c.name`
      )
      .bind(vacationId, mandantId)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((row) => mapCampingplatzRow(row))
  } catch (error) {
    console.error('Error fetching campingplaetze for vacation:', error)
    return []
  }
}

/**
 * Liefert alle Campingplatz-Aufenthalte (Stays) eines Urlaubs inkl. Dauer,
 * sortiert nach Startdatum (ohne Datum zuletzt). Mehrfachzuordnungen bleiben als
 * separate Einträge erhalten.
 */
function mapVacationCampingStayRow(
  row: Record<string, unknown>,
  withBookingFields: boolean
): VacationCampingStay {
  return {
    id: String(row.stay_id),
    urlaub_id: String(row.stay_urlaub_id),
    campingplatz_id: String(row.stay_campingplatz_id),
    start_datum: row.stay_start != null ? String(row.stay_start) : null,
    end_datum: row.stay_end != null ? String(row.stay_end) : null,
    sort_index: row.stay_sort != null ? Number(row.stay_sort) : null,
    notizen: row.stay_notizen != null ? String(row.stay_notizen) : null,
    platznummer:
      withBookingFields && row.stay_platznummer != null
        ? String(row.stay_platznummer)
        : null,
    buchungsnummer:
      withBookingFields && row.stay_buchungsnummer != null
        ? String(row.stay_buchungsnummer)
        : null,
    buchungsstatus:
      withBookingFields && row.stay_buchungsstatus != null
        ? String(row.stay_buchungsstatus)
        : null,
    checkin_zeit:
      withBookingFields && row.stay_checkin_zeit != null
        ? String(row.stay_checkin_zeit)
        : null,
    checkout_zeit:
      withBookingFields && row.stay_checkout_zeit != null
        ? String(row.stay_checkout_zeit)
        : null,
    zugangscode:
      withBookingFields && row.stay_zugangscode != null
        ? String(row.stay_zugangscode)
        : null,
    unterkunftstyp:
      withBookingFields && row.stay_unterkunftstyp != null
        ? String(row.stay_unterkunftstyp)
        : null,
    preis_gesamt:
      withBookingFields && row.stay_preis_gesamt != null
        ? Number(row.stay_preis_gesamt)
        : null,
    waehrung:
      withBookingFields && row.stay_waehrung != null ? String(row.stay_waehrung) : null,
    anzahlung_betrag:
      withBookingFields && row.stay_anzahlung_betrag != null
        ? Number(row.stay_anzahlung_betrag)
        : null,
    restzahlung_faellig_am:
      withBookingFields && row.stay_restzahlung_faellig_am != null
        ? String(row.stay_restzahlung_faellig_am)
        : null,
    buchungsdatum:
      withBookingFields && row.stay_buchungsdatum != null
        ? String(row.stay_buchungsdatum)
        : null,
    stornierungsfrist:
      withBookingFields && row.stay_stornierungsfrist != null
        ? String(row.stay_stornierungsfrist)
        : null,
    extras_json:
      withBookingFields && row.stay_extras_json != null
        ? String(row.stay_extras_json)
        : null,
    kontakt_platz:
      withBookingFields && row.stay_kontakt_platz != null
        ? String(row.stay_kontakt_platz)
        : null,
    notizen_buchung:
      withBookingFields && row.stay_notizen_buchung != null
        ? String(row.stay_notizen_buchung)
        : null,
    buchung_abreise_extra_tag:
      withBookingFields && row.stay_buchung_abreise_extra_tag != null
        ? Number(row.stay_buchung_abreise_extra_tag)
        : null,
    buchung_end_datum:
      withBookingFields && row.stay_buchung_end_datum != null
        ? String(row.stay_buchung_end_datum)
        : null,
    stellplatz_lat:
      row.stay_stellplatz_lat != null && Number.isFinite(Number(row.stay_stellplatz_lat))
        ? Number(row.stay_stellplatz_lat)
        : null,
    stellplatz_lng:
      row.stay_stellplatz_lng != null && Number.isFinite(Number(row.stay_stellplatz_lng))
        ? Number(row.stay_stellplatz_lng)
        : null,
    wohnwagen_heading_deg:
      row.stay_wohnwagen_heading_deg != null &&
      Number.isFinite(Number(row.stay_wohnwagen_heading_deg))
        ? Number(row.stay_wohnwagen_heading_deg)
        : null,
    created_at: String(row.stay_created_at || ''),
    campingplatz: mapCampingplatzRow(row),
  }
}

export async function getCampingStaysForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<VacationCampingStay[]> {
  const byVacation = await getCampingStaysForVacations(db, mandantId, [vacationId])
  return byVacation.get(vacationId) ?? []
}

/** Batch: Aufenthalte mehrerer Urlaube in einer D1-Abfrage. */
export async function getCampingStaysForVacations(
  db: D1Database,
  mandantId: string,
  vacationIds: string[]
): Promise<Map<string, VacationCampingStay[]>> {
  const grouped = new Map<string, VacationCampingStay[]>()
  for (const id of vacationIds) grouped.set(id, [])
  if (vacationIds.length === 0) return grouped

  const placeholders = vacationIds.map(() => '?').join(',')
  const batchJoin = `
         FROM urlaub_campingplaetze uc
         JOIN campingplaetze c ON uc.campingplatz_id = c.id AND c.mandant_id = uc.mandant_id
         LEFT JOIN campingplatz_fotos cf
           ON cf.campingplatz_id = c.id AND cf.is_cover = 1 AND cf.mandant_id = c.mandant_id
         WHERE uc.mandant_id = ? AND uc.urlaub_id IN (${placeholders})
         ORDER BY uc.urlaub_id, (uc.start_datum IS NULL), uc.start_datum, COALESCE(uc.sort_index, 999999), c.name`

  const baseSelect = `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name,
         uc.id AS stay_id, uc.urlaub_id AS stay_urlaub_id, uc.campingplatz_id AS stay_campingplatz_id,
         uc.start_datum AS stay_start, uc.end_datum AS stay_end,
         uc.sort_index AS stay_sort, uc.notizen AS stay_notizen,
         uc.created_at AS stay_created_at`

  const bookingSelect = `,
         uc.platznummer AS stay_platznummer, uc.buchungsnummer AS stay_buchungsnummer,
         uc.buchungsstatus AS stay_buchungsstatus, uc.checkin_zeit AS stay_checkin_zeit,
         uc.checkout_zeit AS stay_checkout_zeit, uc.zugangscode AS stay_zugangscode,
         uc.unterkunftstyp AS stay_unterkunftstyp, uc.preis_gesamt AS stay_preis_gesamt,
         uc.waehrung AS stay_waehrung, uc.anzahlung_betrag AS stay_anzahlung_betrag,
         uc.restzahlung_faellig_am AS stay_restzahlung_faellig_am,
         uc.buchungsdatum AS stay_buchungsdatum, uc.stornierungsfrist AS stay_stornierungsfrist,
         uc.extras_json AS stay_extras_json, uc.kontakt_platz AS stay_kontakt_platz,
         uc.notizen_buchung AS stay_notizen_buchung,
         uc.buchung_abreise_extra_tag AS stay_buchung_abreise_extra_tag,
         uc.buchung_end_datum AS stay_buchung_end_datum`

  const stellplatzSelect = `,
         uc.stellplatz_lat AS stay_stellplatz_lat, uc.stellplatz_lng AS stay_stellplatz_lng,
         uc.wohnwagen_heading_deg AS stay_wohnwagen_heading_deg`

  const selectVariants = [
    baseSelect + bookingSelect + stellplatzSelect,
    baseSelect + bookingSelect,
    baseSelect,
  ]

  for (let i = 0; i < selectVariants.length; i++) {
    const select = selectVariants[i]
    const withBooking = i < 2
    try {
      const result = await db
        .prepare(select + batchJoin)
        .bind(mandantId, ...vacationIds)
        .all<Record<string, unknown>>()
      for (const row of result.results ?? []) {
        const stay = mapVacationCampingStayRow(row, withBooking)
        const list = grouped.get(stay.urlaub_id)
        if (list) list.push(stay)
        else grouped.set(stay.urlaub_id, [stay])
      }
      return grouped
    } catch (error) {
      if (i === selectVariants.length - 1) {
        console.error('Error batch fetching camping stays:', error)
        return grouped
      }
      console.warn(
        'Batch camping stays query fallback (fehlende Spalten?) – nächste Variante wird versucht:',
        error
      )
    }
  }
  return grouped
}

export type StayStellplatzFields = {
  stellplatz_lat?: number | null
  stellplatz_lng?: number | null
  wohnwagen_heading_deg?: number | null
}

/** Stellplatz-Pin / Wohnwagen-Heading für Sonnenausrichtung speichern. */
/** `false` bei ungültigen Werten oder wenn der Aufenthalt nicht zum Team gehört */
export async function updateCampingStayStellplatz(
  db: D1Database,
  mandantId: string,
  stayId: string,
  fields: StayStellplatzFields
): Promise<boolean> {
  try {
    const lat =
      fields.stellplatz_lat != null && Number.isFinite(fields.stellplatz_lat)
        ? Number(fields.stellplatz_lat)
        : null
    const lng =
      fields.stellplatz_lng != null && Number.isFinite(fields.stellplatz_lng)
        ? Number(fields.stellplatz_lng)
        : null
    if ((lat == null) !== (lng == null)) return false
    if (lat != null && (lat < -90 || lat > 90 || lng! < -180 || lng! > 180)) return false

    let heading =
      fields.wohnwagen_heading_deg != null && Number.isFinite(fields.wohnwagen_heading_deg)
        ? Number(fields.wohnwagen_heading_deg)
        : null
    if (heading != null) {
      heading = ((heading % 360) + 360) % 360
    }

    const r = await db
      .prepare(
        `UPDATE urlaub_campingplaetze SET
          stellplatz_lat = ?, stellplatz_lng = ?, wohnwagen_heading_deg = ?
         WHERE id = ? AND mandant_id = ?`
      )
      .bind(lat, lng, heading, stayId, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating stay stellplatz:', error)
    return false
  }
}

export type RestzahlungAttentionStay = {
  id: string
  urlaub_id: string
  restzahlung_faellig_am: string
  preis_gesamt: number | null
  anzahlung_betrag: number | null
  waehrung: string | null
  campingplatz_name: string
  urlaub_titel: string
}

/** Aufenthalte mit offener Restzahlung für den Heute-Hub. */
export async function getRestzahlungAttentionStays(
  db: D1Database,
  mandantId: string
): Promise<RestzahlungAttentionStay[]> {
  try {
    const res = await db
      .prepare(
        `SELECT uc.id, uc.urlaub_id, uc.restzahlung_faellig_am,
                uc.preis_gesamt, uc.anzahlung_betrag, uc.waehrung,
                c.name AS campingplatz_name, v.titel AS urlaub_titel
         FROM urlaub_campingplaetze uc
         JOIN campingplaetze c ON c.id = uc.campingplatz_id AND c.mandant_id = uc.mandant_id
         JOIN urlaube v ON v.id = uc.urlaub_id AND v.mandant_id = uc.mandant_id
         WHERE uc.mandant_id = ?
           AND uc.restzahlung_faellig_am IS NOT NULL
           AND trim(uc.restzahlung_faellig_am) != ''
           AND (uc.buchungsstatus IS NULL OR uc.buchungsstatus NOT IN ('bezahlt', 'storniert'))
         ORDER BY uc.restzahlung_faellig_am ASC`
      )
      .bind(mandantId)
      .all<{
        id: string
        urlaub_id: string
        restzahlung_faellig_am: string
        preis_gesamt: number | null
        anzahlung_betrag: number | null
        waehrung: string | null
        campingplatz_name: string
        urlaub_titel: string
      }>()
    return (res.results ?? []).map((row) => ({
      id: row.id,
      urlaub_id: row.urlaub_id,
      restzahlung_faellig_am: String(row.restzahlung_faellig_am),
      preis_gesamt: row.preis_gesamt != null ? Number(row.preis_gesamt) : null,
      anzahlung_betrag: row.anzahlung_betrag != null ? Number(row.anzahlung_betrag) : null,
      waehrung: row.waehrung != null ? String(row.waehrung) : null,
      campingplatz_name: row.campingplatz_name,
      urlaub_titel: row.urlaub_titel,
    }))
  } catch (error) {
    console.error('Error fetching restzahlung attention stays:', error)
    return []
  }
}

/**
 * Plätze aller sichtbaren Urlaube für die Urlaubsliste, je Urlaub in Reihenfolge der Aufenthalte.
 * Eine Abfrage, nur die angezeigten Spalten – läuft bei jedem Öffnen der Liste (CPU, 1102).
 * Urlaube ohne Platz fehlen im Ergebnis.
 */
export async function getPlaetzeDerUrlaube(
  db: D1Database,
  mandantId: string,
  { userId, mitreisenderId }: { userId: string; mitreisenderId?: string }
): Promise<Record<string, UrlaubCampingplatz[]>> {
  const sql = `SELECT uc.urlaub_id, c.id, c.name, c.land, c.ort, c.photo_name,
       cf.id AS cover_foto_id, cf.google_photo_name AS cover_google_photo_name,
       r.distance_km AS anfahrt_km,
       MIN(uc.start_datum) AS first_start, MAX(uc.end_datum) AS last_end,
       MIN(CASE uc.buchungsstatus WHEN 'storniert' THEN 0 WHEN 'angefragt' THEN 2 WHEN 'gebucht' THEN 3
         WHEN 'bezahlt' THEN 4 ELSE 1 END) AS status_rang,
       MIN(COALESCE(uc.sort_index, 999999)) AS min_sort
     FROM urlaub_campingplaetze uc
     JOIN campingplaetze c ON uc.campingplatz_id = c.id AND c.mandant_id = uc.mandant_id
     LEFT JOIN campingplatz_fotos cf
       ON cf.campingplatz_id = c.id AND cf.is_cover = 1 AND cf.mandant_id = c.mandant_id
     LEFT JOIN users u ON u.id = ? AND u.heimat_lat IS NOT NULL AND u.heimat_lng IS NOT NULL
     LEFT JOIN campingplatz_routen_cache r ON r.user_id = u.id AND r.campingplatz_id = c.id
     WHERE uc.mandant_id = ?${
       mitreisenderId
         ? ` AND uc.urlaub_id IN (SELECT um.urlaub_id FROM urlaub_mitreisende um
           WHERE um.mitreisender_id = ? AND um.mandant_id = uc.mandant_id)`
         : ''
     }
     GROUP BY uc.urlaub_id, c.id
     ORDER BY uc.urlaub_id, (first_start IS NULL), first_start, min_sort, c.land, c.bundesland, c.ort, c.name`
  const { results } = await db
    .prepare(sql)
    .bind(userId, mandantId, ...(mitreisenderId ? [mitreisenderId] : []))
    .all<
      Omit<UrlaubCampingplatz, 'aufenthalt_von' | 'aufenthalt_bis' | 'buchungsstatus'> & {
        urlaub_id: string
        first_start: string | null
        last_end: string | null
        status_rang: number
      }
    >()
  const out: Record<string, UrlaubCampingplatz[]> = {}
  for (const row of results ?? []) {
    ;(out[row.urlaub_id] ??= []).push({
      id: row.id,
      name: row.name,
      land: row.land,
      ort: row.ort,
      photo_name: row.photo_name,
      cover_foto_id: row.cover_foto_id,
      cover_google_photo_name: row.cover_google_photo_name,
      anfahrt_km: row.anfahrt_km,
      aufenthalt_von: row.first_start?.slice(0, 10) ?? null,
      aufenthalt_bis: row.last_end?.slice(0, 10) ?? null,
      buchungsstatus: STATUS_NACH_RANG[row.status_rang] ?? null,
    })
  }
  return out
}

export type CampingStayInput = {
  id?: string | null
  campingplatz_id: string
  start_datum?: string | null
  end_datum?: string | null
  notizen?: string | null
}

/**
 * Setzt die Campingplatz-Aufenthalte eines Urlaubs neu (ersetzt alle bisherigen Zuordnungen).
 * Mehrfachzuordnung desselben Campingplatzes ist möglich. Nach dem Setzen wird der
 * Reisezeitraum des Urlaubs aus den Aufenthaltsdauern abgeleitet (frühester Start /
 * spätestes Ende), sofern mindestens ein Aufenthalt datiert ist.
 */
export async function setCampingplaetzeForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  stays: CampingStayInput[]
): Promise<boolean> {
  const { setCampingplaetzeForVacationPreservingBooking } = await import('../booking-db')
  return setCampingplaetzeForVacationPreservingBooking(db, mandantId, vacationId, stays)
}

/**
 * Leitet startdatum/enddatum des Urlaubs aus den datierten Campingplatz-Aufenthalten ab
 * (MIN(start_datum) / MAX(end_datum)) und speichert sie. Gibt es keinen datierten
 * Aufenthalt, bleiben die bestehenden Urlaubsdaten unverändert.
 */
export async function deriveAndPersistVacationDates(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<void> {
  const row = await db
    .prepare(
      `SELECT MIN(start_datum) AS min_start, MAX(end_datum) AS max_end
       FROM urlaub_campingplaetze
       WHERE urlaub_id = ? AND mandant_id = ? AND start_datum IS NOT NULL AND start_datum != ''`
    )
    .bind(vacationId, mandantId)
    .first<{ min_start: string | null; max_end: string | null }>()

  const minStart = row?.min_start || null
  const maxEnd = row?.max_end || minStart || null
  if (!minStart) return

  await db
    .prepare(
      `UPDATE urlaube SET startdatum = ?, enddatum = ?, updated_at = datetime('now')
       WHERE id = ? AND mandant_id = ?`
    )
    .bind(minStart, maxEnd, vacationId, mandantId)
    .run()

  await recalculateOptimierungFaelligkeitenFuerUrlaub(db, vacationId)
}
