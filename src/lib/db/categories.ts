/**
 * Haupt- und Unterkategorien
 *
 * Mandantenfähig (#403): Jede Funktion bekommt das aktive Team (`mandantId`). Kategorien und
 * Hauptkategorien gehören genau einem Team; Verweise (Hauptkategorie, Pauschal-Transport) müssen im
 * selben Team liegen, sonst wird nichts geschrieben. Fremde IDs verhalten sich wie unbekannte.
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { Category, MainCategory } from './types'

/** SQL-Bedingung: optionaler Pauschal-Transport liegt im Team (Binds: transportId, transportId, mandantId) */
const TRANSPORT_IM_TEAM =
  '(? IS NULL OR EXISTS (SELECT 1 FROM transportmittel t WHERE t.id = ? AND t.mandant_id = ?))'

/**
 * Abrufen aller Hauptkategorien
 */
export async function getMainCategories(db: D1Database, mandantId: string): Promise<MainCategory[]> {
  try {
    const result = await db
      .prepare(
        `SELECT id, titel, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id
         FROM hauptkategorien WHERE mandant_id = ? ORDER BY reihenfolge`
      )
      .bind(mandantId)
      .all<MainCategory & { pauschal_pro_person?: number }>()
    return (result.results || []).map((r) => ({
      id: r.id,
      titel: r.titel,
      reihenfolge: r.reihenfolge,
      pauschalgewicht: r.pauschalgewicht,
      pauschal_pro_person: !!(r.pauschal_pro_person ?? 0),
      pauschal_transport_id: r.pauschal_transport_id ?? null
    }))
  } catch (error) {
    console.error('Error fetching main categories:', error)
    return []
  }
}

/**
 * Abrufen aller Kategorien mit ihren Hauptkategorien
 */
export async function getCategoriesWithMainCategories(
  db: D1Database,
  mandantId: string
): Promise<Array<Category & { hauptkategorie_titel: string }>> {
  try {
    const query = `
      SELECT
        k.id, k.titel, k.hauptkategorie_id, k.reihenfolge,
        k.pauschalgewicht, k.pauschal_pro_person, k.pauschal_transport_id,
        hk.titel as hauptkategorie_titel
      FROM kategorien k
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id AND hk.mandant_id = k.mandant_id
      WHERE k.mandant_id = ?
      ORDER BY hk.reihenfolge, k.reihenfolge
    `
    const result = await db
      .prepare(query)
      .bind(mandantId)
      .all<Category & { hauptkategorie_titel: string; pauschal_pro_person?: number }>()
    return (result.results || []).map((r) => ({
      ...r,
      pauschal_pro_person: !!(r.pauschal_pro_person ?? 0)
    }))
  } catch (error) {
    console.error('Error fetching categories with main categories:', error)
    return []
  }
}

/**
 * Erstellen einer neuen Hauptkategorie
 */
export async function createMainCategory(
  db: D1Database,
  mandantId: string,
  titel: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const order = reihenfolge ?? 999
    const transportId = pauschal_transport_id ?? null
    const r = await db
      .prepare(
        `INSERT INTO hauptkategorien
         (id, titel, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id, mandant_id)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${TRANSPORT_IM_TEAM}`
      )
      .bind(
        id,
        titel,
        order,
        pauschalgewicht ?? null,
        pauschal_pro_person ? 1 : 0,
        transportId,
        mandantId,
        transportId,
        transportId,
        mandantId
      )
      .run()
    return (r.meta?.changes ?? 0) > 0 ? id : null
  } catch (error) {
    console.error('Error creating main category:', error)
    return null
  }
}

/**
 * Aktualisieren einer Hauptkategorie
 */
export async function updateMainCategory(
  db: D1Database,
  mandantId: string,
  id: string,
  titel: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<boolean> {
  try {
    const fields: string[] = ['titel = ?']
    const values: (string | number | null)[] = [titel]
    if (reihenfolge !== undefined) {
      fields.push('reihenfolge = ?')
      values.push(reihenfolge)
    }
    if (pauschalgewicht !== undefined) {
      fields.push('pauschalgewicht = ?')
      values.push(pauschalgewicht)
    }
    if (pauschal_pro_person !== undefined) {
      fields.push('pauschal_pro_person = ?')
      values.push(pauschal_pro_person ? 1 : 0)
    }
    const transportId = pauschal_transport_id ?? null
    if (pauschal_transport_id !== undefined) {
      fields.push('pauschal_transport_id = ?')
      values.push(transportId)
    }
    values.push(id, mandantId, transportId, transportId, mandantId)
    const r = await db
      .prepare(
        `UPDATE hauptkategorien SET ${fields.join(', ')}
         WHERE id = ? AND mandant_id = ? AND ${TRANSPORT_IM_TEAM}`
      )
      .bind(...values)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating main category:', error)
    return false
  }
}

/**
 * Löschen einer Hauptkategorie
 */
export async function deleteMainCategory(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    // Check if there are categories using this main category
    const categories = await db
      .prepare('SELECT COUNT(*) as count FROM kategorien WHERE hauptkategorie_id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .first<{ count: number }>()

    if (categories && categories.count > 0) {
      throw new Error('Cannot delete main category with existing categories')
    }

    const r = await db
      .prepare('DELETE FROM hauptkategorien WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting main category:', error)
    return false
  }
}

/**
 * Erstellen einer neuen Kategorie (nur unter einer Hauptkategorie des Teams)
 */
export async function createCategory(
  db: D1Database,
  mandantId: string,
  titel: string,
  hauptkategorieId: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const order = reihenfolge ?? 999
    const transportId = pauschal_transport_id ?? null
    const r = await db
      .prepare(
        `INSERT INTO kategorien
         (id, titel, hauptkategorie_id, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id, mandant_id)
         SELECT ?, ?, hk.id, ?, ?, ?, ?, hk.mandant_id
         FROM hauptkategorien hk
         WHERE hk.id = ? AND hk.mandant_id = ? AND ${TRANSPORT_IM_TEAM}`
      )
      .bind(
        id,
        titel,
        order,
        pauschalgewicht ?? null,
        pauschal_pro_person ? 1 : 0,
        transportId,
        hauptkategorieId,
        mandantId,
        transportId,
        transportId,
        mandantId
      )
      .run()
    return (r.meta?.changes ?? 0) > 0 ? id : null
  } catch (error) {
    console.error('Error creating category:', error)
    return null
  }
}

/**
 * Aktualisieren einer Kategorie
 */
export async function updateCategory(
  db: D1Database,
  mandantId: string,
  id: string,
  titel: string,
  hauptkategorieId?: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<boolean> {
  try {
    const fields: string[] = ['titel = ?']
    const values: (string | number | null)[] = [titel]

    if (hauptkategorieId !== undefined) {
      fields.push('hauptkategorie_id = ?')
      values.push(hauptkategorieId)
    }

    if (reihenfolge !== undefined) {
      fields.push('reihenfolge = ?')
      values.push(reihenfolge)
    }

    if (pauschalgewicht !== undefined) {
      fields.push('pauschalgewicht = ?')
      values.push(pauschalgewicht)
    }

    if (pauschal_pro_person !== undefined) {
      fields.push('pauschal_pro_person = ?')
      values.push(pauschal_pro_person ? 1 : 0)
    }

    const transportId = pauschal_transport_id ?? null
    if (pauschal_transport_id !== undefined) {
      fields.push('pauschal_transport_id = ?')
      values.push(transportId)
    }

    // Neue Hauptkategorie nur aus dem eigenen Team
    const hauptkategorieBedingung =
      hauptkategorieId !== undefined
        ? 'AND EXISTS (SELECT 1 FROM hauptkategorien hk WHERE hk.id = ? AND hk.mandant_id = ?)'
        : ''
    values.push(id, mandantId, transportId, transportId, mandantId)
    if (hauptkategorieId !== undefined) values.push(hauptkategorieId, mandantId)

    const r = await db
      .prepare(
        `UPDATE kategorien SET ${fields.join(', ')}
         WHERE id = ? AND mandant_id = ? AND ${TRANSPORT_IM_TEAM} ${hauptkategorieBedingung}`
      )
      .bind(...values)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating category:', error)
    return false
  }
}

/**
 * Löschen einer Kategorie
 */
export async function deleteCategory(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    // Check if there are equipment items using this category
    const equipment = await db
      .prepare('SELECT COUNT(*) as count FROM ausruestungsgegenstaende WHERE kategorie_id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .first<{ count: number }>()

    if (equipment && equipment.count > 0) {
      throw new Error('Cannot delete category with existing equipment items')
    }

    const r = await db
      .prepare('DELETE FROM kategorien WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting category:', error)
    return false
  }
}
