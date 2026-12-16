/**
 * Urlaube
 *
 * Mandantenfähig (#403): Funktionen bekommen das aktive Team (`mandantId`) und filtern danach.
 * Fremde IDs verhalten sich wie unbekannte. Für Crons und Integrationen, die (noch) über alle
 * Teams laufen, gibt es die ausdrücklich benannten `…AlleTeams`-Varianten; welche Dateien sie
 * nutzen dürfen, hält `mandanten-sql-waechter.test.ts` fest.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { ensureVacationTransportDefaults } from './transport'
import type { Vacation } from './types'

/**
 * Urlaube des Teams.
 * Für Gäste: optional nur Urlaube, in denen der Mitreisende enthalten ist
 */
export async function getVacations(
  db: D1Database,
  mandantId: string,
  mitreisenderIdFilter?: string | null
): Promise<Vacation[]> {
  if (mitreisenderIdFilter) {
    const result = await db
      .prepare(
        `SELECT u.* FROM urlaube u
         INNER JOIN urlaub_mitreisende um ON u.id = um.urlaub_id AND um.mandant_id = u.mandant_id
         WHERE u.mandant_id = ? AND um.mitreisender_id = ?
         ORDER BY u.startdatum DESC`
      )
      .bind(mandantId, mitreisenderIdFilter)
      .all<Vacation>()
    return result.results || []
  }
  const result = await db
    .prepare('SELECT * FROM urlaube WHERE mandant_id = ? ORDER BY startdatum DESC')
    .bind(mandantId)
    .all<Vacation>()
  return result.results || []
}

/** Cron/Integrationen: Urlaube aller Teams, jeweils mit `mandant_id` */
export async function getVacationsAlleTeams(db: D1Database): Promise<Vacation[]> {
  const result = await db
    .prepare('SELECT * FROM urlaube WHERE mandant_id IS NOT NULL ORDER BY startdatum DESC')
    .all<Vacation>()
  return result.results || []
}

/** Einzelner Urlaub des Teams */
export async function getVacation(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<Vacation | null> {
  const result = await db
    .prepare('SELECT * FROM urlaube WHERE id = ? AND mandant_id = ?')
    .bind(id, mandantId)
    .first<Vacation>()
  return result || null
}

/** Cron/Integrationen: Urlaub ohne Team-Prüfung (der Aufrufer kennt nur die ID); mit `mandant_id` */
export async function getVacationAlleTeams(db: D1Database, id: string): Promise<Vacation | null> {
  const result = await db
    .prepare('SELECT * FROM urlaube WHERE id = ? AND mandant_id IS NOT NULL')
    .bind(id)
    .first<Vacation>()
  return result || null
}

/**
 * Team eines Urlaubs – Übergang für Module, die das Team noch nicht durchreichen
 * (z. B. Mitreisende), bis sie umgestellt sind (#403).
 */
export async function mandantVonUrlaub(db: D1Database, urlaubId: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT mandant_id FROM urlaube WHERE id = ?')
    .bind(urlaubId)
    .first<{ mandant_id: string }>()
  return row?.mandant_id ?? null
}

/**
 * Erstellen einer neuen Urlaubsreise
 */
export async function createVacation(
  db: D1Database,
  mandantId: string,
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
    // Urlaub und Packliste gemeinsam; die Packliste erbt das Team
    await db.batch([
      db
        .prepare(
          `INSERT INTO urlaube (
            id, mandant_id, titel, startdatum, abfahrtdatum, enddatum,
            reiseziel_name, reiseziel_adresse, land_region, packliste_default_ansicht
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          mandantId,
          vacation.titel,
          vacation.startdatum,
          vacation.abfahrtdatum || null,
          vacation.enddatum,
          vacation.reiseziel_name,
          vacation.reiseziel_adresse || null,
          vacation.land_region || null,
          defaultAnsicht
        ),
      db
        .prepare('INSERT INTO packlisten (id, urlaub_id, mandant_id) VALUES (?, ?, ?)')
        .bind(crypto.randomUUID(), id, mandantId),
    ])

    await ensureVacationTransportDefaults(db, mandantId, id, vacation.startdatum, vacation.abfahrtdatum)

    return getVacation(db, mandantId, id)
  } catch (error) {
    console.error('Error creating vacation:', error)
    return null
  }
}

/**
 * Aktualisieren einer Urlaubsreise; `null`, wenn unbekannt oder anderes Team
 */
export async function updateVacation(
  db: D1Database,
  mandantId: string,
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
  const fields: string[] = []
  const values: (string | number | null)[] = []
  const set = (col: string, val: string | null) => {
    fields.push(`${col} = ?`)
    values.push(val)
  }

  if (updates.titel !== undefined) set('titel', updates.titel)
  if (updates.startdatum !== undefined) set('startdatum', updates.startdatum)
  if (updates.abfahrtdatum !== undefined) set('abfahrtdatum', updates.abfahrtdatum)
  if (updates.enddatum !== undefined) set('enddatum', updates.enddatum)
  if (updates.reiseziel_name !== undefined) set('reiseziel_name', updates.reiseziel_name)
  if (updates.reiseziel_adresse !== undefined) set('reiseziel_adresse', updates.reiseziel_adresse)
  if (updates.land_region !== undefined) set('land_region', updates.land_region)
  if (updates.packliste_default_ansicht !== undefined) {
    set('packliste_default_ansicht', updates.packliste_default_ansicht === 'alles' ? 'alles' : 'packliste')
  }

  if (fields.length === 0) return getVacation(db, mandantId, id)

  values.push(id, mandantId)
  await db
    .prepare(`UPDATE urlaube SET ${fields.join(', ')} WHERE id = ? AND mandant_id = ?`)
    .bind(...values)
    .run()

  return getVacation(db, mandantId, id)
}

/**
 * Löschen einer Urlaubsreise; `false`, wenn unbekannt oder anderes Team.
 * Packliste und Zuordnungen hängen per ON DELETE CASCADE am Urlaub.
 */
export async function deleteVacation(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  const r = await db
    .prepare('DELETE FROM urlaube WHERE id = ? AND mandant_id = ?')
    .bind(id, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}
