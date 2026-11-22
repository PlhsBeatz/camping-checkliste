/**
 * Haupt- und Unterkategorien
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { Category, MainCategory } from './types'

/**
 * Abrufen aller Hauptkategorien
 */
export async function getMainCategories(db: D1Database): Promise<MainCategory[]> {
  try {
    const result = await db
      .prepare(
        'SELECT id, titel, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id FROM hauptkategorien ORDER BY reihenfolge'
      )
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
export async function getCategoriesWithMainCategories(db: D1Database): Promise<Array<Category & { hauptkategorie_titel: string }>> {
  try {
    const query = `
      SELECT 
        k.id, k.titel, k.hauptkategorie_id, k.reihenfolge,
        k.pauschalgewicht, k.pauschal_pro_person, k.pauschal_transport_id,
        hk.titel as hauptkategorie_titel
      FROM kategorien k
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      ORDER BY hk.reihenfolge, k.reihenfolge
    `
    const result = await db.prepare(query).all<Category & { hauptkategorie_titel: string; pauschal_pro_person?: number }>()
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
  titel: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const order = reihenfolge ?? 999
    await db
      .prepare(
        'INSERT INTO hauptkategorien (id, titel, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(id, titel, order, pauschalgewicht ?? null, pauschal_pro_person ? 1 : 0, pauschal_transport_id ?? null)
      .run()
    return id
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
    if (pauschal_transport_id !== undefined) {
      fields.push('pauschal_transport_id = ?')
      values.push(pauschal_transport_id)
    }
    values.push(id)
    await db.prepare(`UPDATE hauptkategorien SET ${fields.join(', ')} WHERE id = ?`).bind(...values).run()
    return true
  } catch (error) {
    console.error('Error updating main category:', error)
    return false
  }
}

/**
 * Löschen einer Hauptkategorie
 */
export async function deleteMainCategory(db: D1Database, id: string): Promise<boolean> {
  try {
    // Check if there are categories using this main category
    const categories = await db
      .prepare('SELECT COUNT(*) as count FROM kategorien WHERE hauptkategorie_id = ?')
      .bind(id)
      .first<{ count: number }>()
    
    if (categories && categories.count > 0) {
      throw new Error('Cannot delete main category with existing categories')
    }
    
    await db.prepare('DELETE FROM hauptkategorien WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting main category:', error)
    return false
  }
}

/**
 * Erstellen einer neuen Kategorie
 */
export async function createCategory(
  db: D1Database,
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
    await db
      .prepare(
        'INSERT INTO kategorien (id, titel, hauptkategorie_id, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        id,
        titel,
        hauptkategorieId,
        order,
        pauschalgewicht ?? null,
        pauschal_pro_person ? 1 : 0,
        pauschal_transport_id ?? null
      )
      .run()
    return id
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

    if (pauschal_transport_id !== undefined) {
      fields.push('pauschal_transport_id = ?')
      values.push(pauschal_transport_id)
    }

    values.push(id)

    await db
      .prepare(`UPDATE kategorien SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run()
    return true
  } catch (error) {
    console.error('Error updating category:', error)
    return false
  }
}

/**
 * Löschen einer Kategorie
 */
export async function deleteCategory(db: D1Database, id: string): Promise<boolean> {
  try {
    // Check if there are equipment items using this category
    const equipment = await db
      .prepare('SELECT COUNT(*) as count FROM ausruestungsgegenstaende WHERE kategorie_id = ?')
      .bind(id)
      .first<{ count: number }>()
    
    if (equipment && equipment.count > 0) {
      throw new Error('Cannot delete category with existing equipment items')
    }
    
    await db.prepare('DELETE FROM kategorien WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting category:', error)
    return false
  }
}
