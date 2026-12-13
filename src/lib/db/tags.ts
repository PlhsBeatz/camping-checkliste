/**
 * Tags und Tag-Kategorien
 */

import type { D1Database } from '@cloudflare/workers-types'
import { parseRegel } from '../packing-quantity'
import type { EquipmentItem, Tag, TagKategorie } from './types'

/**
 * ==========================================
 * TAG-VERWALTUNG
 * ==========================================
 */

/**
 * Alle Tag-Kategorien (Sortierung wie in der Verwaltung)
 */
export async function getTagKategorien(db: D1Database): Promise<TagKategorie[]> {
  try {
    const result = await db
      .prepare('SELECT * FROM tag_kategorien ORDER BY reihenfolge, titel')
      .all<TagKategorie>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching tag_kategorien:', error)
    return []
  }
}

/**
 * Tag-Kategorie aktualisieren (z. B. Reihenfolge nach Drag-and-Drop)
 */
export async function updateTagKategorie(
  db: D1Database,
  id: string,
  titel: string,
  reihenfolge: number
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE tag_kategorien SET titel = ?, reihenfolge = ? WHERE id = ?')
      .bind(titel, reihenfolge, id)
      .run()
    return true
  } catch (error) {
    console.error('Error updating tag_kategorie:', error)
    return false
  }
}

/**
 * Neue Tag-Kategorie anlegen
 */
export async function createTagKategorie(
  db: D1Database,
  titel: string,
  reihenfolge: number
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    await db
      .prepare('INSERT INTO tag_kategorien (id, titel, reihenfolge) VALUES (?, ?, ?)')
      .bind(id, titel, reihenfolge)
      .run()
    return id
  } catch (error) {
    console.error('Error creating tag_kategorie:', error)
    return null
  }
}

/**
 * Tag-Kategorie löschen inkl. aller zugehörigen Tags und Ausrüstungs-Zuordnungen
 */
export async function deleteTagKategorie(db: D1Database, id: string): Promise<boolean> {
  try {
    const tagsResult = await db
      .prepare('SELECT id FROM tags WHERE tag_kategorie_id = ?')
      .bind(id)
      .all<{ id: string }>()
    const tagIds = tagsResult.results?.map((r) => r.id) ?? []
    for (const tagId of tagIds) {
      await deleteTag(db, tagId)
    }
    await db.prepare('DELETE FROM tag_kategorien WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting tag_kategorie:', error)
    return false
  }
}

function rowToTag(row: Record<string, unknown>): Tag {
  return {
    id: String(row.id),
    titel: String(row.titel),
    farbe: row.farbe != null ? String(row.farbe) : null,
    icon: row.icon != null ? String(row.icon) : null,
    beschreibung: row.beschreibung != null ? String(row.beschreibung) : null,
    tag_kategorie_id: String(row.tag_kategorie_id ?? ''),
    reihenfolge: Number(row.reihenfolge ?? 0),
    created_at: String(row.created_at || ''),
  }
}

/**
 * Abrufen aller Tags (nach Tag-Kategorie und Reihenfolge)
 */
export async function getTags(db: D1Database): Promise<Tag[]> {
  try {
    const result = await db
      .prepare(`
        SELECT t.id, t.titel, t.farbe, t.icon, t.beschreibung, t.tag_kategorie_id, t.reihenfolge, t.created_at
        FROM tags t
        INNER JOIN tag_kategorien tk ON t.tag_kategorie_id = tk.id
        ORDER BY tk.reihenfolge, t.reihenfolge, t.titel
      `)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((r) => rowToTag(r))
  } catch (error) {
    console.error('Error fetching tags:', error)
    return []
  }
}

/**
 * Erstellen eines neuen Tags
 */
export async function createTag(
  db: D1Database,
  titel: string,
  tagKategorieId: string,
  reihenfolge: number,
  farbe?: string | null,
  icon?: string | null,
  beschreibung?: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    await db
      .prepare(
        'INSERT INTO tags (id, titel, farbe, icon, beschreibung, tag_kategorie_id, reihenfolge) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(id, titel, farbe || null, icon || null, beschreibung || null, tagKategorieId, reihenfolge)
      .run()
    return id
  } catch (error) {
    console.error('Error creating tag:', error)
    return null
  }
}

/**
 * Aktualisieren eines Tags
 */
export async function updateTag(
  db: D1Database,
  id: string,
  titel: string,
  tagKategorieId: string,
  reihenfolge: number,
  farbe?: string | null,
  icon?: string | null,
  beschreibung?: string | null
): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE tags SET titel = ?, farbe = ?, icon = ?, beschreibung = ?, tag_kategorie_id = ?, reihenfolge = ? WHERE id = ?'
      )
      .bind(titel, farbe || null, icon || null, beschreibung || null, tagKategorieId, reihenfolge, id)
      .run()
    return true
  } catch (error) {
    console.error('Error updating tag:', error)
    return false
  }
}

/**
 * Löschen eines Tags
 */
export async function deleteTag(db: D1Database, id: string): Promise<boolean> {
  try {
    // Erst alle Zuordnungen löschen
    await db
      .prepare('DELETE FROM ausruestungsgegenstaende_tags WHERE tag_id = ?')
      .bind(id)
      .run()
    
    // Dann den Tag selbst löschen
    await db.prepare('DELETE FROM tags WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting tag:', error)
    return false
  }
}

/**
 * Batch: Alle Tag-Equipment-Zuordnungen in einer Query laden
 * Rückgabe: Map<gegenstand_id, Tag[]>
 */
export async function getAllTagsForEquipment(db: D1Database): Promise<Map<string, Tag[]>> {
  try {
    const result = await db
      .prepare(`
        SELECT at.gegenstand_id,
               t.id, t.titel, t.farbe, t.icon, t.beschreibung, t.tag_kategorie_id, t.reihenfolge, t.created_at
        FROM ausruestungsgegenstaende_tags at
        JOIN tags t ON t.id = at.tag_id
        INNER JOIN tag_kategorien tk ON t.tag_kategorie_id = tk.id
        ORDER BY tk.reihenfolge, t.reihenfolge, t.titel
      `)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    const map = new Map<string, Tag[]>()
    for (const row of rows) {
      const gegenstandId = String(row.gegenstand_id)
      const { gegenstand_id: _g, ...rest } = row
      const tag = rowToTag(rest)
      const existing = map.get(gegenstandId) || []
      existing.push(tag)
      map.set(gegenstandId, existing)
    }
    return map
  } catch (error) {
    console.error('Error fetching all tags for equipment:', error)
    return new Map()
  }
}

/**
 * Batch: Tags für mehrere Ausrüstungsgegenstände laden
 * Rückgabe: Map<gegenstand_id, Tag[]>
 */
export async function getTagsForEquipmentBatch(
  db: D1Database,
  gegenstandIds: string[]
): Promise<Map<string, Tag[]>> {
  if (gegenstandIds.length === 0) return new Map()
  try {
    const placeholders = gegenstandIds.map(() => '?').join(', ')
    const result = await db
      .prepare(`
        SELECT at.gegenstand_id,
               t.id, t.titel, t.farbe, t.icon, t.beschreibung, t.tag_kategorie_id, t.reihenfolge, t.created_at
        FROM ausruestungsgegenstaende_tags at
        JOIN tags t ON t.id = at.tag_id
        INNER JOIN tag_kategorien tk ON t.tag_kategorie_id = tk.id
        WHERE at.gegenstand_id IN (${placeholders})
        ORDER BY tk.reihenfolge, t.reihenfolge, t.titel
      `)
      .bind(...gegenstandIds)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    const map = new Map<string, Tag[]>()
    for (const row of rows) {
      const gegenstandId = String(row.gegenstand_id)
      const { gegenstand_id: _g, ...rest } = row
      const tag = rowToTag(rest)
      const existing = map.get(gegenstandId) || []
      existing.push(tag)
      map.set(gegenstandId, existing)
    }
    return map
  } catch (error) {
    console.error('Error fetching tags for equipment batch:', error)
    return new Map()
  }
}

const D1_MAX_BIND_PARAMS = 99

/**
 * Batch: Standard-Mitreisende für mehrere Ausrüstungsgegenstände laden
 * Rückgabe: Map<gegenstand_id, string[]>
 * Batching bei >99 IDs wegen D1-Parameter-Limit
 */
export async function getStandardMitreisendeForEquipmentBatch(
  db: D1Database,
  gegenstandIds: string[]
): Promise<Map<string, string[]>> {
  if (gegenstandIds.length === 0) return new Map()
  const map = new Map<string, string[]>()
  try {
    for (let i = 0; i < gegenstandIds.length; i += D1_MAX_BIND_PARAMS) {
      const chunk = gegenstandIds.slice(i, i + D1_MAX_BIND_PARAMS)
      const placeholders = chunk.map(() => '?').join(', ')
      const result = await db
        .prepare(`
          SELECT gegenstand_id, mitreisender_id
          FROM ausruestungsgegenstaende_standard_mitreisende
          WHERE gegenstand_id IN (${placeholders})
        `)
        .bind(...chunk)
        .all<{ gegenstand_id: string; mitreisender_id: string }>()
      const rows = result.results || []
      for (const row of rows) {
        const gegenstandId = String(row.gegenstand_id)
        const existing = map.get(gegenstandId) || []
        existing.push(String(row.mitreisender_id))
        map.set(gegenstandId, existing)
      }
    }
    return map
  } catch (error) {
    console.error('Error fetching standard mitreisende for equipment batch:', error)
    return new Map()
  }
}

/**
 * Abrufen der Tags für einen Ausrüstungsgegenstand
 */
export async function getTagsForEquipment(db: D1Database, gegenstandId: string): Promise<Tag[]> {
  try {
    const result = await db
      .prepare(`
        SELECT t.id, t.titel, t.farbe, t.icon, t.beschreibung, t.tag_kategorie_id, t.reihenfolge, t.created_at
        FROM tags t
        INNER JOIN ausruestungsgegenstaende_tags at ON t.id = at.tag_id
        INNER JOIN tag_kategorien tk ON t.tag_kategorie_id = tk.id
        WHERE at.gegenstand_id = ?
        ORDER BY tk.reihenfolge, t.reihenfolge, t.titel
      `)
      .bind(gegenstandId)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((r) => rowToTag(r))
  } catch (error) {
    console.error('Error fetching tags for equipment:', error)
    return []
  }
}

/**
 * Setzen der Tags für einen Ausrüstungsgegenstand (ersetzt alle bisherigen)
 */
export async function setTagsForEquipment(
  db: D1Database,
  gegenstandId: string,
  tagIds: string[]
): Promise<boolean> {
  try {
    // Erst alle bisherigen Zuordnungen löschen
    await db
      .prepare('DELETE FROM ausruestungsgegenstaende_tags WHERE gegenstand_id = ?')
      .bind(gegenstandId)
      .run()
    
    // Dann neue Zuordnungen hinzufügen
    for (const tagId of tagIds) {
      await db
        .prepare('INSERT INTO ausruestungsgegenstaende_tags (gegenstand_id, tag_id) VALUES (?, ?)')
        .bind(gegenstandId, tagId)
        .run()
    }
    
    return true
  } catch (error) {
    console.error('Error setting tags for equipment:', error)
    return false
  }
}

/**
 * Abrufen aller Ausrüstungsgegenstände mit bestimmten Tags
 */
export async function getEquipmentByTags(
  db: D1Database,
  tagIds: string[],
  includeStandard: boolean = true
): Promise<EquipmentItem[]> {
  try {
    let query = `
      SELECT DISTINCT
        a.*,
        k.titel as kategorie_titel,
        h.titel as hauptkategorie_titel,
        t.name as transport_name
      FROM ausruestungsgegenstaende a
      LEFT JOIN kategorien k ON a.kategorie_id = k.id
      LEFT JOIN hauptkategorien h ON k.hauptkategorie_id = h.id
      LEFT JOIN transportmittel t ON a.transport_id = t.id AND t.mandant_id = a.mandant_id
      WHERE (
    `
    
    if (includeStandard) {
      query += 'a.is_standard = 1'
      if (tagIds.length > 0) {
        query += ' OR '
      }
    }
    
    if (tagIds.length > 0) {
      query += `
        a.id IN (
          SELECT gegenstand_id 
          FROM ausruestungsgegenstaende_tags 
          WHERE tag_id IN (${tagIds.map(() => '?').join(', ')})
        )
      `
    }
    
    query += `) AND a.status NOT IN ('Ausgemustert', 'Fest Installiert') ORDER BY h.reihenfolge, k.reihenfolge, a.was`
    
    const stmt = db.prepare(query)
    const result = await stmt.bind(...tagIds).all<Record<string, unknown>>()
    const rows = result.results || []

    const items: EquipmentItem[] = []
    for (const row of rows) {
      const id = String(row.id)
      const rawTyp = row.mitreisenden_typ
      const mitreisenden_typ = (rawTyp === 'alle' || rawTyp === 'ausgewaehlte' ? rawTyp : 'pauschal') as 'pauschal' | 'alle' | 'ausgewaehlte'
      items.push({
        id,
        was: String(row.was),
        kategorie_id: String(row.kategorie_id),
        kategorie_titel: row.kategorie_titel ? String(row.kategorie_titel) : undefined,
        hauptkategorie_titel: row.hauptkategorie_titel ? String(row.hauptkategorie_titel) : undefined,
        transport_id: row.transport_id ? String(row.transport_id) : null,
        transport_name: row.transport_name ? String(row.transport_name) : undefined,
        einzelgewicht: row.einzelgewicht != null ? Number(row.einzelgewicht) : 0,
        standard_anzahl: row.standard_anzahl != null ? Number(row.standard_anzahl) : 1,
        status: String(row.status || 'Normal'),
        details: row.details ? String(row.details) : '',
        is_standard: !!row.is_standard,
        mitreisenden_typ,
        standard_mitreisende: [], // wird von equipment-by-tags Route per Batch ergänzt
        mengenregel: parseRegel(row.mengenregel as string | null | undefined),
        tags: [],
        links: [],
        created_at: String(row.created_at || ''),
      })
    }
    return items
  } catch (error) {
    console.error('Error fetching equipment by tags:', error)
    return []
  }
}
