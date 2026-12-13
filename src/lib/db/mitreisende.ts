/**
 * Mitreisende und Mitreisenden-Gruppen
 */

import type { D1Database } from '@cloudflare/workers-types'
import { getTransportGruppeIdsForVacation, pruneVacationTransportsToGruppen } from './transport'
import { mandantVonUrlaub } from './vacations'
import type { MitreisendenGruppe, Mitreisender, Personentyp } from './types'
import { normalizeUserRole } from '../mandanten/legacy-rollen'

/**
 * ========================================
 * MITREISENDE (TRAVELERS) FUNCTIONS
 * ========================================
 */

/**
 * Abrufen aller Mitreisenden
 */
function sqliteBool(v: unknown): boolean {
  return v === true || v === 1
}

type MitreisenderRowRaw = {
  id: string
  name: string
  user_id?: string | null
  /** Verknüpftes Konto laut Mitgliedschaft im Team des Mitreisenden (#402) */
  mm_user_id?: string | null
  user_email?: string | null
  user_role?: string | null
  gruppe_name?: string | null
  gruppe_id?: string | null
  urlaub_standard_mitnehmen?: number | boolean | null
  is_default_member?: number | boolean
  personentyp?: string | null
  farbe?: string | null
  koerpergewicht?: number | null
  sitz_transport_id?: string | null
  created_at: string
}

function mapMitreisenderRow(r: MitreisenderRowRaw): Mitreisender {
  return {
    id: r.id,
    name: r.name,
    user_id: r.mm_user_id ?? null,
    user_email: r.user_email ?? null,
    user_role: normalizeUserRole(r.user_role),
    is_default_member: sqliteBool(r.is_default_member),
    personentyp: (r.personentyp === 'kind' ? 'kind' : 'erwachsen') as Personentyp,
    gruppe_id: r.gruppe_id ?? null,
    gruppe_name: r.gruppe_name ?? null,
    urlaub_standard_mitnehmen: sqliteBool(r.urlaub_standard_mitnehmen),
    farbe: r.farbe ?? null,
    koerpergewicht: r.koerpergewicht != null ? Number(r.koerpergewicht) : null,
    sitz_transport_id: r.sitz_transport_id ?? null,
    created_at: r.created_at,
  }
}

const MITREISENDE_SELECT = `
  SELECT m.*, mm.user_id as mm_user_id, u.email as user_email, mm.rolle as user_role,
         g.name as gruppe_name, g.urlaub_standard_mitnehmen
  FROM mitreisende m
  LEFT JOIN mandant_mitglieder mm ON mm.mitreisender_id = m.id AND mm.mandant_id = m.mandant_id
  LEFT JOIN users u ON u.id = mm.user_id
  LEFT JOIN mitreisenden_gruppe g ON m.gruppe_id = g.id
`

export async function getMitreisendenGruppen(db: D1Database): Promise<MitreisendenGruppe[]> {
  try {
    const result = await db
      .prepare(
        'SELECT * FROM mitreisenden_gruppe ORDER BY sort_order ASC, name ASC'
      )
      .all<{
        id: string
        name: string
        sort_order: number
        ist_standard_familie: number
        urlaub_standard_mitnehmen: number
        created_at: string
      }>()
    return (result.results || []).map((g) => ({
      id: g.id,
      name: g.name,
      sort_order: g.sort_order,
      created_at: g.created_at,
      ist_standard_familie: g.ist_standard_familie === 1,
      urlaub_standard_mitnehmen: g.urlaub_standard_mitnehmen === 1,
    }))
  } catch (error) {
    console.error('Error fetching mitreisenden_gruppe:', error)
    return []
  }
}

export async function countMitreisendeInGruppe(db: D1Database, gruppeId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS c FROM mitreisende WHERE gruppe_id = ?')
    .bind(gruppeId)
    .first<{ c: number }>()
  return row?.c ?? 0
}

export async function createMitreisendenGruppe(
  db: D1Database,
  name: string,
  options: { urlaubStandardMitnehmen?: boolean; sortOrder?: number } = {}
): Promise<string | null> {
  try {
    const trimmed = name.trim()
    if (!trimmed) return null
    const id = crypto.randomUUID()
    let sortOrder = options.sortOrder
    if (sortOrder === undefined) {
      const maxRow = await db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM mitreisenden_gruppe')
        .first<{ m: number }>()
      sortOrder = (maxRow?.m ?? -1) + 1
    }
    await db
      .prepare(
        `INSERT INTO mitreisenden_gruppe (id, name, sort_order, ist_standard_familie, urlaub_standard_mitnehmen)
         VALUES (?, ?, ?, 0, ?)`
      )
      .bind(id, trimmed, sortOrder, options.urlaubStandardMitnehmen ? 1 : 0)
      .run()
    return id
  } catch (error) {
    console.error('Error creating mitreisenden_gruppe:', error)
    return null
  }
}

export async function updateMitreisendenGruppe(
  db: D1Database,
  id: string,
  options: {
    name?: string
    urlaubStandardMitnehmen?: boolean
    sortOrder?: number
  }
): Promise<boolean> {
  try {
    const fields: string[] = []
    const values: (string | number)[] = []
    if (options.name !== undefined) {
      const trimmed = options.name.trim()
      if (!trimmed) return false
      fields.push('name = ?')
      values.push(trimmed)
    }
    if (options.urlaubStandardMitnehmen !== undefined) {
      fields.push('urlaub_standard_mitnehmen = ?')
      values.push(options.urlaubStandardMitnehmen ? 1 : 0)
    }
    if (options.sortOrder !== undefined) {
      fields.push('sort_order = ?')
      values.push(options.sortOrder)
    }
    if (fields.length === 0) return true
    values.push(id)
    const result = await db
      .prepare(`UPDATE mitreisenden_gruppe SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run()
    return (result.meta.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating mitreisenden_gruppe:', error)
    return false
  }
}

export async function deleteMitreisendenGruppe(db: D1Database, id: string): Promise<boolean> {
  try {
    const count = await countMitreisendeInGruppe(db, id)
    if (count > 0) return false
    const result = await db
      .prepare('DELETE FROM mitreisenden_gruppe WHERE id = ?')
      .bind(id)
      .run()
    return (result.meta.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting mitreisenden_gruppe:', error)
    return false
  }
}

export async function resolveDefaultGruppeId(db: D1Database, preferStandard: boolean): Promise<string> {
  if (preferStandard) {
    const row = await db
      .prepare(
        `SELECT id FROM mitreisenden_gruppe
         WHERE urlaub_standard_mitnehmen = 1
         ORDER BY sort_order ASC, name ASC LIMIT 1`
      )
      .first<{ id: string }>()
    if (row?.id) return row.id
  }
  const fallback = await db
    .prepare(
      `SELECT id FROM mitreisenden_gruppe ORDER BY sort_order ASC, name ASC LIMIT 1`
    )
    .first<{ id: string }>()
  return fallback?.id ?? (preferStandard ? 'grp-familie' : 'grp-weitere')
}

export async function mitreisendenGruppeExists(db: D1Database, id: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS ok FROM mitreisenden_gruppe WHERE id = ?')
    .bind(id)
    .first<{ ok: number }>()
  return row != null
}

/** Gibt es überhaupt einen Haushalt? (Default-Zuordnung braucht mindestens einen) */
export async function hasAnyMitreisendenGruppe(db: D1Database): Promise<boolean> {
  const row = await db.prepare('SELECT 1 AS ok FROM mitreisenden_gruppe LIMIT 1').first<{ ok: number }>()
  return row != null
}

export async function getMitreisenderStammdaten(
  db: D1Database,
  id: string
): Promise<{ personentyp: Personentyp; gruppe_id: string | null } | null> {
  const row = await db
    .prepare('SELECT personentyp, gruppe_id FROM mitreisende WHERE id = ?')
    .bind(id)
    .first<{ personentyp: string; gruppe_id: string | null }>()
  if (!row) return null
  return {
    personentyp: row.personentyp === 'kind' ? 'kind' : 'erwachsen',
    gruppe_id: row.gruppe_id,
  }
}

export async function getMitreisende(db: D1Database): Promise<Mitreisender[]> {
  try {
    const result = await db.prepare(`${MITREISENDE_SELECT} ORDER BY m.name`).all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching mitreisende:', error)
    return []
  }
}

/**
 * Abrufen der Mitreisenden für einen bestimmten Urlaub
 */
export async function getMitreisendeForVacation(db: D1Database, vacationId: string): Promise<Mitreisender[]> {
  try {
    const result = await db
      .prepare(`
        SELECT m.*, mm.user_id as mm_user_id, u.email as user_email, mm.rolle as user_role,
               g.name as gruppe_name, g.urlaub_standard_mitnehmen,
               um.transport_id as sitz_transport_id
        FROM mitreisende m
        INNER JOIN urlaub_mitreisende um ON m.id = um.mitreisender_id
        LEFT JOIN mandant_mitglieder mm ON mm.mitreisender_id = m.id AND mm.mandant_id = m.mandant_id
        LEFT JOIN users u ON u.id = mm.user_id
        LEFT JOIN mitreisenden_gruppe g ON m.gruppe_id = g.id
        WHERE um.urlaub_id = ?
        ORDER BY m.name
      `)
      .bind(vacationId)
      .all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching mitreisende for vacation:', error)
    return []
  }
}

/**
 * Erstellen eines neuen Mitreisenden
 */
export async function createMitreisender(
  db: D1Database,
  name: string,
  options: {
    /** @deprecated wird ignoriert – Verknüpfung über mandant_mitglieder (#402) */
    userId?: string | null
    isDefaultMember?: boolean
    gruppeId?: string | null
    personentyp?: Personentyp
    farbe?: string | null
    koerpergewicht?: number | null
  } = {}
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    let gruppeId = options.gruppeId ?? null
    if (!gruppeId) {
      gruppeId = await resolveDefaultGruppeId(db, options.isDefaultMember !== false)
    } else if (!(await mitreisendenGruppeExists(db, gruppeId))) {
      throw new Error('Der gewählte Haushalt existiert nicht.')
    }
    const personentyp = options.personentyp ?? 'erwachsen'
    const defaultGruppe = await resolveDefaultGruppeId(db, true)
    const isDefault = options.isDefaultMember ?? gruppeId === defaultGruppe
    const koerpergewicht =
      options.koerpergewicht != null && Number.isFinite(options.koerpergewicht) && options.koerpergewicht > 0
        ? Number(options.koerpergewicht)
        : null
    await db
      .prepare(
        'INSERT INTO mitreisende (id, name, user_id, is_default_member, farbe, gruppe_id, personentyp, koerpergewicht) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        id,
        name,
        null, // Konto-Verknüpfung nur über Einladung/„Mir zuordnen“ (#402)
        isDefault ? 1 : 0,
        options.farbe || null,
        gruppeId,
        personentyp,
        koerpergewicht
      )
      .run()
    return id
  } catch (error) {
    console.error('Error creating mitreisender:', error)
    throw error instanceof Error ? error : new Error(String(error))
  }
}

/**
 * Aktualisieren eines Mitreisenden
 */
export async function updateMitreisender(
  db: D1Database,
  id: string,
  name: string,
  options: {
    /** @deprecated wird ignoriert – Verknüpfung über mandant_mitglieder (#402) */
    userId?: string | null
    isDefaultMember?: boolean
    gruppeId?: string | null
    personentyp?: Personentyp
    farbe?: string | null
    koerpergewicht?: number | null
  } = {}
): Promise<boolean> {
  try {
    // user_id wird nicht mehr hier gesetzt: die Verknüpfung mit einem Konto entsteht nur über
    // Einladung bzw. „Mir zuordnen“ und steht in mandant_mitglieder (#402)
    const fields: string[] = ['name = ?', 'farbe = ?']
    const values: (string | number | null)[] = [name, options.farbe ?? null]

    if (options.isDefaultMember !== undefined) {
      fields.push('is_default_member = ?')
      values.push(options.isDefaultMember ? 1 : 0)
    }
    if (options.gruppeId !== undefined) {
      if (options.gruppeId !== null && !(await mitreisendenGruppeExists(db, options.gruppeId))) {
        throw new Error('Der gewählte Haushalt existiert nicht.')
      }
      fields.push('gruppe_id = ?')
      values.push(options.gruppeId)
    }
    if (options.personentyp !== undefined) {
      fields.push('personentyp = ?')
      values.push(options.personentyp)
    }
    if (options.koerpergewicht !== undefined) {
      fields.push('koerpergewicht = ?')
      values.push(
        options.koerpergewicht != null &&
          Number.isFinite(options.koerpergewicht) &&
          options.koerpergewicht > 0
          ? Number(options.koerpergewicht)
          : null
      )
    }

    values.push(id)
    await db
      .prepare(`UPDATE mitreisende SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run()
    return true
  } catch (error) {
    console.error('Error updating mitreisender:', error)
    throw error instanceof Error ? error : new Error(String(error))
  }
}

/**
 * Löschen eines Mitreisenden
 */
export async function deleteMitreisender(db: D1Database, id: string): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM mitreisende WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting mitreisender:', error)
    return false
  }
}

/**
 * Hinzufügen eines Mitreisenden zu einem Urlaub
 */
export async function addMitreisenderToVacation(
  db: D1Database,
  vacationId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    await db
      .prepare('INSERT OR IGNORE INTO urlaub_mitreisende (urlaub_id, mitreisender_id) VALUES (?, ?)')
      .bind(vacationId, mitreisenderId)
      .run()
    return true
  } catch (error) {
    console.error('Error adding mitreisender to vacation:', error)
    return false
  }
}

/**
 * Entfernen eines Mitreisenden von einem Urlaub
 */
export async function removeMitreisenderFromVacation(
  db: D1Database,
  vacationId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM urlaub_mitreisende WHERE urlaub_id = ? AND mitreisender_id = ?')
      .bind(vacationId, mitreisenderId)
      .run()
    return true
  } catch (error) {
    console.error('Error removing mitreisender from vacation:', error)
    return false
  }
}

/**
 * Setzen der Mitreisenden für einen Urlaub (ersetzt alle bisherigen).
 * Optional: Sitzfahrzeug pro Person (transport_id).
 */
export async function setMitreisendeForVacation(
  db: D1Database,
  vacationId: string,
  mitreisendeIds: string[],
  sitzTransportByMitreisender?: Record<string, string | null | undefined>
): Promise<boolean> {
  try {
    // Bestehende Sitzplatz-Zuordnungen merken, falls nicht neu übergeben
    const prevSitz = new Map<string, string | null>()
    if (!sitzTransportByMitreisender) {
      const prev = await db
        .prepare(
          'SELECT mitreisender_id, transport_id FROM urlaub_mitreisende WHERE urlaub_id = ?'
        )
        .bind(vacationId)
        .all<{ mitreisender_id: string; transport_id: string | null }>()
      for (const r of prev.results || []) {
        prevSitz.set(r.mitreisender_id, r.transport_id ?? null)
      }
    }

    await db.prepare('DELETE FROM urlaub_mitreisende WHERE urlaub_id = ?').bind(vacationId).run()

    const unique = [...new Set(mitreisendeIds.filter(Boolean))]
    if (unique.length > 0) {
      const stmts = unique.map((mitreisenderId) => {
        const sitz =
          sitzTransportByMitreisender !== undefined
            ? sitzTransportByMitreisender[mitreisenderId] ?? null
            : prevSitz.get(mitreisenderId) ?? null
        return db
          .prepare(
            'INSERT INTO urlaub_mitreisende (urlaub_id, mitreisender_id, transport_id) VALUES (?, ?, ?)'
          )
          .bind(vacationId, mitreisenderId, sitz)
      })
      await db.batch(stmts)
    }

    // Übergang bis zum Mitreisenden-Modul (#403): Team aus dem Urlaub
    const mandantId = await mandantVonUrlaub(db, vacationId)
    if (mandantId) {
      const gruppeIds = await getTransportGruppeIdsForVacation(db, vacationId)
      await pruneVacationTransportsToGruppen(db, mandantId, vacationId, gruppeIds)
    }

    return true
  } catch (error) {
    console.error('Error setting mitreisende for vacation:', error)
    return false
  }
}

/**
 * Abrufen der Standard-Mitreisenden für einen Ausrüstungsgegenstand
 */
export async function getStandardMitreisendeForEquipment(
  db: D1Database,
  gegenstandId: string
): Promise<string[]> {
  try {
    const result = await db
      .prepare('SELECT mitreisender_id FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ?')
      .bind(gegenstandId)
      .all<{ mitreisender_id: string }>()
    return result.results?.map(r => r.mitreisender_id) || []
  } catch (error) {
    console.error('Error fetching standard mitreisende for equipment:', error)
    return []
  }
}

/**
 * Setzen der Standard-Mitreisenden für einen Ausrüstungsgegenstand
 */
export async function setStandardMitreisendeForEquipment(
  db: D1Database,
  gegenstandId: string,
  mitreisendeIds: string[]
): Promise<boolean> {
  try {
    // Erst alle bisherigen Zuordnungen löschen
    await db
      .prepare('DELETE FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ?')
      .bind(gegenstandId)
      .run()
    
    // Dann neue Zuordnungen hinzufügen
    for (const mitreisenderId of mitreisendeIds) {
      await db
        .prepare('INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id) VALUES (?, ?)')
        .bind(gegenstandId, mitreisenderId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error setting standard mitreisende for equipment:', error)
    return false
  }
}

/**
 * Mitreisende der Gruppen mit urlaub_standard_mitnehmen (Vorauswahl neuer Urlaube)
 */
export async function getDefaultMitreisende(db: D1Database): Promise<Mitreisender[]> {
  try {
    const result = await db
      .prepare(`
        ${MITREISENDE_SELECT}
        WHERE g.urlaub_standard_mitnehmen = 1
        ORDER BY m.name
      `)
      .all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching default mitreisende:', error)
    return []
  }
}
