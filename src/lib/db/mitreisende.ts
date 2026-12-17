/**
 * Mitreisende und Mitreisenden-Gruppen (Haushalte)
 *
 * Mandantenfähigkeit (#403): Alle Funktionen nehmen das aktive Team; jede Abfrage filtert danach.
 * Fremde IDs verhalten sich wie unbekannte. Haushalt, Urlaub und Sitzfahrzeug müssen im selben Team liegen.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { getTransportGruppeIdsForVacation, pruneVacationTransportsToGruppen } from './transport'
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
  LEFT JOIN mitreisenden_gruppe g ON m.gruppe_id = g.id AND g.mandant_id = m.mandant_id
`

export async function getMitreisendenGruppen(db: D1Database, mandantId: string): Promise<MitreisendenGruppe[]> {
  try {
    const result = await db
      .prepare(
        `SELECT id, name, sort_order, ist_standard_familie, urlaub_standard_mitnehmen, created_at
         FROM mitreisenden_gruppe WHERE mandant_id = ? ORDER BY sort_order ASC, name ASC`
      )
      .bind(mandantId)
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

export async function countMitreisendeInGruppe(
  db: D1Database,
  mandantId: string,
  gruppeId: string
): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS c FROM mitreisende WHERE gruppe_id = ? AND mandant_id = ?')
    .bind(gruppeId, mandantId)
    .first<{ c: number }>()
  return row?.c ?? 0
}

export async function createMitreisendenGruppe(
  db: D1Database,
  mandantId: string,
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
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM mitreisenden_gruppe WHERE mandant_id = ?')
        .bind(mandantId)
        .first<{ m: number }>()
      sortOrder = (maxRow?.m ?? -1) + 1
    }
    await db
      .prepare(
        `INSERT INTO mitreisenden_gruppe (id, name, sort_order, ist_standard_familie, urlaub_standard_mitnehmen, mandant_id)
         VALUES (?, ?, ?, 0, ?, ?)`
      )
      .bind(id, trimmed, sortOrder, options.urlaubStandardMitnehmen ? 1 : 0, mandantId)
      .run()
    return id
  } catch (error) {
    console.error('Error creating mitreisenden_gruppe:', error)
    return null
  }
}

export async function updateMitreisendenGruppe(
  db: D1Database,
  mandantId: string,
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
    if (fields.length === 0) return mitreisendenGruppeExists(db, mandantId, id)
    values.push(id, mandantId)
    const result = await db
      .prepare(`UPDATE mitreisenden_gruppe SET ${fields.join(', ')} WHERE id = ? AND mandant_id = ?`)
      .bind(...values)
      .run()
    return (result.meta.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating mitreisenden_gruppe:', error)
    return false
  }
}

export async function deleteMitreisendenGruppe(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    const count = await countMitreisendeInGruppe(db, mandantId, id)
    if (count > 0) return false
    const result = await db
      .prepare('DELETE FROM mitreisenden_gruppe WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    return (result.meta.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting mitreisenden_gruppe:', error)
    return false
  }
}

/**
 * Standard-Haushalt des Teams (bevorzugt einer mit „im Urlaub standardmäßig dabei“).
 * `null`, wenn das Team noch keinen Haushalt hat.
 */
export async function resolveDefaultGruppeId(
  db: D1Database,
  mandantId: string,
  preferStandard: boolean
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT id FROM mitreisenden_gruppe
       WHERE mandant_id = ?
       ORDER BY ${preferStandard ? 'urlaub_standard_mitnehmen DESC, ' : ''}sort_order ASC, name ASC LIMIT 1`
    )
    .bind(mandantId)
    .first<{ id: string }>()
  return row?.id ?? null
}

export async function mitreisendenGruppeExists(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS ok FROM mitreisenden_gruppe WHERE id = ? AND mandant_id = ?')
    .bind(id, mandantId)
    .first<{ ok: number }>()
  return row != null
}

/** Gibt es im Team überhaupt einen Haushalt? (Default-Zuordnung braucht mindestens einen) */
export async function hasAnyMitreisendenGruppe(db: D1Database, mandantId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS ok FROM mitreisenden_gruppe WHERE mandant_id = ? LIMIT 1')
    .bind(mandantId)
    .first<{ ok: number }>()
  return row != null
}

export async function getMitreisenderStammdaten(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<{ personentyp: Personentyp; gruppe_id: string | null } | null> {
  const row = await db
    .prepare('SELECT personentyp, gruppe_id FROM mitreisende WHERE id = ? AND mandant_id = ?')
    .bind(id, mandantId)
    .first<{ personentyp: string; gruppe_id: string | null }>()
  if (!row) return null
  return {
    personentyp: row.personentyp === 'kind' ? 'kind' : 'erwachsen',
    gruppe_id: row.gruppe_id,
  }
}

export async function getMitreisende(db: D1Database, mandantId: string): Promise<Mitreisender[]> {
  try {
    const result = await db
      .prepare(`${MITREISENDE_SELECT} WHERE m.mandant_id = ? ORDER BY m.name`)
      .bind(mandantId)
      .all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching mitreisende:', error)
    return []
  }
}

/**
 * Abrufen der Mitreisenden für einen bestimmten Urlaub des Teams
 */
export async function getMitreisendeForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<Mitreisender[]> {
  try {
    const result = await db
      .prepare(`
        SELECT m.*, mm.user_id as mm_user_id, u.email as user_email, mm.rolle as user_role,
               g.name as gruppe_name, g.urlaub_standard_mitnehmen,
               um.transport_id as sitz_transport_id
        FROM mitreisende m
        INNER JOIN urlaub_mitreisende um ON m.id = um.mitreisender_id AND um.mandant_id = m.mandant_id
        LEFT JOIN mandant_mitglieder mm ON mm.mitreisender_id = m.id AND mm.mandant_id = m.mandant_id
        LEFT JOIN users u ON u.id = mm.user_id
        LEFT JOIN mitreisenden_gruppe g ON m.gruppe_id = g.id AND g.mandant_id = m.mandant_id
        WHERE um.urlaub_id = ? AND um.mandant_id = ?
        ORDER BY m.name
      `)
      .bind(vacationId, mandantId)
      .all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching mitreisende for vacation:', error)
    return []
  }
}

function koerpergewichtOderNull(v: number | null | undefined): number | null {
  return v != null && Number.isFinite(v) && v > 0 ? Number(v) : null
}

/**
 * Erstellen eines neuen Mitreisenden im Team
 */
export async function createMitreisender(
  db: D1Database,
  mandantId: string,
  name: string,
  options: {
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
      gruppeId = await resolveDefaultGruppeId(db, mandantId, options.isDefaultMember !== false)
      if (!gruppeId) throw new Error('Bitte zuerst einen Haushalt anlegen.')
    } else if (!(await mitreisendenGruppeExists(db, mandantId, gruppeId))) {
      throw new Error('Der gewählte Haushalt existiert nicht.')
    }
    const personentyp = options.personentyp ?? 'erwachsen'
    const defaultGruppe = await resolveDefaultGruppeId(db, mandantId, true)
    const isDefault = options.isDefaultMember ?? gruppeId === defaultGruppe
    await db
      .prepare(
        `INSERT INTO mitreisende
         (id, name, is_default_member, farbe, gruppe_id, personentyp, koerpergewicht, mandant_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        name,
        isDefault ? 1 : 0,
        options.farbe || null,
        gruppeId,
        personentyp,
        koerpergewichtOderNull(options.koerpergewicht),
        mandantId
      )
      .run()
    return id
  } catch (error) {
    console.error('Error creating mitreisender:', error)
    throw error instanceof Error ? error : new Error(String(error))
  }
}

/**
 * Aktualisieren eines Mitreisenden des Teams; `false`, wenn er nicht zum Team gehört
 */
export async function updateMitreisender(
  db: D1Database,
  mandantId: string,
  id: string,
  name: string,
  options: {
    isDefaultMember?: boolean
    gruppeId?: string | null
    personentyp?: Personentyp
    farbe?: string | null
    koerpergewicht?: number | null
  } = {}
): Promise<boolean> {
  try {
    // Die Verknüpfung mit einem Konto entsteht nur über Einladung bzw. „Mir zuordnen“ und steht
    // in mandant_mitglieder (#402); die Altspalte mitreisende.user_id bleibt unberührt (#403)

    const fields: string[] = ['name = ?', 'farbe = ?']
    const values: (string | number | null)[] = [name, options.farbe ?? null]

    if (options.isDefaultMember !== undefined) {
      fields.push('is_default_member = ?')
      values.push(options.isDefaultMember ? 1 : 0)
    }
    if (options.gruppeId !== undefined) {
      if (options.gruppeId !== null && !(await mitreisendenGruppeExists(db, mandantId, options.gruppeId))) {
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
      values.push(koerpergewichtOderNull(options.koerpergewicht))
    }

    values.push(id, mandantId)
    const r = await db
      .prepare(`UPDATE mitreisende SET ${fields.join(', ')} WHERE id = ? AND mandant_id = ?`)
      .bind(...values)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating mitreisender:', error)
    throw error instanceof Error ? error : new Error(String(error))
  }
}

/**
 * Löschen eines Mitreisenden des Teams; `false`, wenn er nicht (mehr) zum Team gehört
 */
/**
 * Mitreisenden löschen. Ist noch ein Benutzerkonto mit ihm verknüpft, bleibt er stehen (`false`) –
 * sonst bliebe ein Mitglied ohne Person zurück, das in der Verwaltung nicht mehr auftaucht (#405).
 */
export async function deleteMitreisender(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        `DELETE FROM mitreisende WHERE id = ?1 AND mandant_id = ?2
           AND NOT EXISTS (SELECT 1 FROM mandant_mitglieder WHERE mandant_id = ?2 AND mitreisender_id = ?1)`
      )
      .bind(id, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting mitreisender:', error)
    return false
  }
}

/**
 * Setzen der Mitreisenden für einen Urlaub des Teams (ersetzt alle bisherigen).
 * Optional: Sitzfahrzeug pro Person (transport_id). Mitreisende und Fahrzeuge anderer Teams werden
 * übergangen. `null`, wenn der Urlaub nicht zum Team gehört; `false` bei einem Fehler.
 */
export async function setMitreisendeForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  mitreisendeIds: string[],
  sitzTransportByMitreisender?: Record<string, string | null | undefined>
): Promise<boolean | null> {
  try {
    const urlaub = await db
      .prepare('SELECT id FROM urlaube WHERE id = ? AND mandant_id = ?')
      .bind(vacationId, mandantId)
      .first<{ id: string }>()
    if (!urlaub) return null

    // Bestehende Sitzplatz-Zuordnungen merken, falls nicht neu übergeben
    const prevSitz = new Map<string, string | null>()
    if (!sitzTransportByMitreisender) {
      const prev = await db
        .prepare(
          'SELECT mitreisender_id, transport_id FROM urlaub_mitreisende WHERE urlaub_id = ? AND mandant_id = ?'
        )
        .bind(vacationId, mandantId)
        .all<{ mitreisender_id: string; transport_id: string | null }>()
      for (const r of prev.results || []) {
        prevSitz.set(r.mitreisender_id, r.transport_id ?? null)
      }
    }

    const stmts = [
      db
        .prepare('DELETE FROM urlaub_mitreisende WHERE urlaub_id = ? AND mandant_id = ?')
        .bind(vacationId, mandantId),
    ]
    const unique = [...new Set(mitreisendeIds.filter(Boolean))]
    for (const mitreisenderId of unique) {
      const sitz =
        sitzTransportByMitreisender !== undefined
          ? sitzTransportByMitreisender[mitreisenderId] ?? null
          : prevSitz.get(mitreisenderId) ?? null
      // Nur Mitreisende des Teams; ein Sitzfahrzeug außerhalb des Teams fällt weg
      stmts.push(
        db
          .prepare(
            `INSERT INTO urlaub_mitreisende (urlaub_id, mitreisender_id, transport_id, mandant_id)
             SELECT ?1, m.id,
                    (SELECT t.id FROM transportmittel t WHERE t.id = ?2 AND t.mandant_id = m.mandant_id),
                    m.mandant_id
             FROM mitreisende m WHERE m.id = ?3 AND m.mandant_id = ?4`
          )
          .bind(vacationId, sitz, mitreisenderId, mandantId)
      )
    }
    await db.batch(stmts)

    const gruppeIds = await getTransportGruppeIdsForVacation(db, mandantId, vacationId)
    await pruneVacationTransportsToGruppen(db, mandantId, vacationId, gruppeIds)

    return true
  } catch (error) {
    console.error('Error setting mitreisende for vacation:', error)
    return false
  }
}

/**
 * Mitreisende der Haushalte mit urlaub_standard_mitnehmen (Vorauswahl neuer Urlaube)
 */
export async function getDefaultMitreisende(db: D1Database, mandantId: string): Promise<Mitreisender[]> {
  try {
    const result = await db
      .prepare(`
        ${MITREISENDE_SELECT}
        WHERE m.mandant_id = ? AND g.urlaub_standard_mitnehmen = 1
        ORDER BY m.name
      `)
      .bind(mandantId)
      .all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching default mitreisende:', error)
    return []
  }
}
