/**
 * Urlaube
 */

import type { D1Database } from '@cloudflare/workers-types'
import { ensureVacationTransportDefaults } from './transport'
import type { Vacation } from './types'

/**
 * Abrufen aller Urlaubsreisen
 * Für Gäste: optional nur Urlaube, in denen der Mitreisende enthalten ist
 */
export async function getVacations(
  db: D1Database,
  mitreisenderIdFilter?: string | null
): Promise<Vacation[]> {
  try {
    if (mitreisenderIdFilter) {
      const result = await db
        .prepare(
          `SELECT u.* FROM urlaube u
           INNER JOIN urlaub_mitreisende um ON u.id = um.urlaub_id
           WHERE um.mitreisender_id = ?
           ORDER BY u.startdatum DESC`
        )
        .bind(mitreisenderIdFilter)
        .all<Vacation>()
      return result.results || []
    }
    const result = await db.prepare('SELECT * FROM urlaube ORDER BY startdatum DESC').all<Vacation>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching vacations:', error)
    return []
  }
}

/**
 * Abrufen einer einzelnen Urlaubsreise
 */
export async function getVacation(db: D1Database, id: string): Promise<Vacation | null> {
  try {
    const result = await db.prepare('SELECT * FROM urlaube WHERE id = ?').bind(id).first<Vacation>()
    return result || null
  } catch (error) {
    console.error('Error fetching vacation:', error)
    return null
  }
}

/**
 * Erstellen einer neuen Urlaubsreise
 */
export async function createVacation(
  db: D1Database,
  vacation: { 
    titel: string
    startdatum: string
    abfahrtdatum?: string | null
    enddatum: string
    reiseziel_name: string
    reiseziel_adresse?: string | null
    land_region?: string | null
    packliste_default_ansicht?: 'packliste' | 'alles' | null
  }
): Promise<Vacation | null> {
  try {
    const id = crypto.randomUUID()
    const defaultAnsicht = vacation.packliste_default_ansicht === 'alles' ? 'alles' : 'packliste'
    await db
      .prepare(
        'INSERT INTO urlaube (id, titel, startdatum, abfahrtdatum, enddatum, reiseziel_name, reiseziel_adresse, land_region, packliste_default_ansicht) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        id, 
        vacation.titel, 
        vacation.startdatum, 
        vacation.abfahrtdatum || null,
        vacation.enddatum, 
        vacation.reiseziel_name,
        vacation.reiseziel_adresse || null,
        vacation.land_region || null,
        defaultAnsicht
      )
      .run()

    // Auch eine Packliste für diesen Urlaub erstellen
    const packlisteId = crypto.randomUUID()
    await db.prepare('INSERT INTO packlisten (id, urlaub_id) VALUES (?, ?)').bind(packlisteId, id).run()

    await ensureVacationTransportDefaults(
      db,
      id,
      vacation.startdatum,
      vacation.abfahrtdatum
    )

    return getVacation(db, id)
  } catch (error) {
    console.error('Error creating vacation:', error)
    return null
  }
}

/**
 * Aktualisieren einer Urlaubsreise
 */
export async function updateVacation(
  db: D1Database,
  id: string,
  updates: { 
    titel?: string
    startdatum?: string
    abfahrtdatum?: string | null
    enddatum?: string
    reiseziel_name?: string
    reiseziel_adresse?: string | null
    land_region?: string | null
    packliste_default_ansicht?: 'packliste' | 'alles' | null
  }
): Promise<Vacation | null> {
  try {
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.titel !== undefined) {
      fields.push('titel = ?')
      values.push(updates.titel)
    }
    if (updates.startdatum !== undefined) {
      fields.push('startdatum = ?')
      values.push(updates.startdatum)
    }
    if (updates.abfahrtdatum !== undefined) {
      fields.push('abfahrtdatum = ?')
      values.push(updates.abfahrtdatum)
    }
    if (updates.enddatum !== undefined) {
      fields.push('enddatum = ?')
      values.push(updates.enddatum)
    }
    if (updates.reiseziel_name !== undefined) {
      fields.push('reiseziel_name = ?')
      values.push(updates.reiseziel_name)
    }
    if (updates.reiseziel_adresse !== undefined) {
      fields.push('reiseziel_adresse = ?')
      values.push(updates.reiseziel_adresse)
    }
    if (updates.land_region !== undefined) {
      fields.push('land_region = ?')
      values.push(updates.land_region)
    }
    if (updates.packliste_default_ansicht !== undefined) {
      fields.push('packliste_default_ansicht = ?')
      values.push(updates.packliste_default_ansicht === 'alles' ? 'alles' : 'packliste')
    }

    if (fields.length === 0) return getVacation(db, id)

    values.push(id)
    const query = `UPDATE urlaube SET ${fields.join(', ')} WHERE id = ?`
    await db.prepare(query).bind(...values).run()

    return getVacation(db, id)
  } catch (error) {
    console.error('Error updating vacation:', error)
    return null
  }
}

/***
 * Löschen einer Urlaubsreise
 */
export async function deleteVacation(db: D1Database, id: string): Promise<boolean> {
  try {
    // Zuerst alle Packlisten-Einträge löschen
    const packlisten = await db.prepare('SELECT id FROM packlisten WHERE urlaub_id = ?').bind(id).all()
    for (const packliste of packlisten.results || []) {
      await db.prepare('DELETE FROM packlisten_eintraege WHERE packliste_id = ?').bind(packliste.id).run()
    }

    // Dann die Packlisten löschen
    await db.prepare('DELETE FROM packlisten WHERE urlaub_id = ?').bind(id).run()

    // Schließlich den Urlaub löschen
    await db.prepare('DELETE FROM urlaube WHERE id = ?').bind(id).run()

    return true
  } catch (error) {
    console.error('Error deleting vacation:', error)
    return false
  }
}
