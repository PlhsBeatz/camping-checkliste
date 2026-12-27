/**
 * Ausrüstung (Gegenstände)
 *
 * Mandantenfähig (#403): Jede Funktion bekommt das aktive Team (`mandantId`). Gegenstände, Links,
 * Standard-Mitreisende und Tags gehören genau einem Team. Verweise (Kategorie, Transportmittel,
 * Nachfolger, Mitreisende, Tags) müssen im selben Team liegen, sonst wird nichts geschrieben.
 * Fremde IDs verhalten sich wie unbekannte.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { normalizeCalendarDate, todayInAppTimezone } from '../app-timezone'
import { isFutureVacationForEquipmentReplace, optionalCalendarYmd } from '../equipment-lifecycle'
import { type MengenRegel, parseRegel, serializeRegel } from '../packing-quantity'
import { setTagsForEquipment } from './tags'
import { TRANSPORT_NAME_SQL } from './transport-name'
import type { EquipmentItem, EquipmentLink } from './types'

/**
 * SQL-Bedingung: optionale Verweise eines Gegenstands liegen im Team.
 * Binds: transportId ×2, mandantId, ersetztDurchId ×2, mandantId
 */
const VERWEISE_IM_TEAM = `(? IS NULL OR EXISTS (SELECT 1 FROM transportmittel t WHERE t.id = ? AND t.mandant_id = ?))
  AND (? IS NULL OR EXISTS (SELECT 1 FROM ausruestungsgegenstaende n WHERE n.id = ? AND n.mandant_id = ?))`

function verweisBinds(mandantId: string, transportId: string | null, ersetztDurchId: string | null) {
  return [transportId, transportId, mandantId, ersetztDurchId, ersetztDurchId, mandantId]
}

/** Links, Standard-Mitreisende eines Gegenstands neu schreiben (Gegenstand ist bereits im Team geprüft) */
function kinderStatements(
  db: D1Database,
  mandantId: string,
  id: string,
  links: string[] | undefined,
  standardMitreisende: string[] | undefined,
  ersetzen: boolean
) {
  const stmts = []
  if (links !== undefined) {
    if (ersetzen) {
      stmts.push(
        db
          .prepare('DELETE FROM ausruestungsgegenstaende_links WHERE gegenstand_id = ? AND mandant_id = ?')
          .bind(id, mandantId)
      )
    }
    for (const url of links) {
      stmts.push(
        db
          .prepare(
            'INSERT INTO ausruestungsgegenstaende_links (id, gegenstand_id, url, mandant_id) VALUES (?, ?, ?, ?)'
          )
          .bind(crypto.randomUUID(), id, url, mandantId)
      )
    }
  }
  if (standardMitreisende !== undefined) {
    if (ersetzen) {
      stmts.push(
        db
          .prepare(
            'DELETE FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ? AND mandant_id = ?'
          )
          .bind(id, mandantId)
      )
    }
    for (const mitreisenderId of new Set(standardMitreisende)) {
      // Nur Mitreisende des Teams
      stmts.push(
        db
          .prepare(
            `INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id, mandant_id)
             SELECT ?, m.id, m.mandant_id FROM mitreisende m WHERE m.id = ? AND m.mandant_id = ?`
          )
          .bind(id, mitreisenderId, mandantId)
      )
    }
  }
  return stmts
}


/**
 * Abrufen aller Ausrüstungsgegenstände
 * Batch-Loading für Links, Standard-Mitreisende (kein N+1)
 */
export async function getEquipmentItems(db: D1Database, mandantId: string): Promise<EquipmentItem[]> {
  try {
    const query = `
      SELECT 
        ag.*, 
        k.titel as kategorie_titel,
        hk.titel as hauptkategorie_titel,
        ${TRANSPORT_NAME_SQL} as transport_name
      FROM ausruestungsgegenstaende ag
      JOIN kategorien k ON ag.kategorie_id = k.id AND k.mandant_id = ag.mandant_id
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id AND hk.mandant_id = k.mandant_id
      LEFT JOIN transportmittel t ON ag.transport_id = t.id AND t.mandant_id = ag.mandant_id
      WHERE ag.mandant_id = ?
      ORDER BY hk.reihenfolge, k.reihenfolge, ag.was
    `
    // Gegenstände, Links und Standard-Mitreisende des Teams in einem Batch
    const [itemsResult, linksResult, smResult] = await db.batch([
      db.prepare(query).bind(mandantId),
      db
        .prepare(
          'SELECT id, gegenstand_id, url, created_at FROM ausruestungsgegenstaende_links WHERE mandant_id = ?'
        )
        .bind(mandantId),
      db
        .prepare(
          'SELECT gegenstand_id, mitreisender_id FROM ausruestungsgegenstaende_standard_mitreisende WHERE mandant_id = ?'
        )
        .bind(mandantId),
    ])
    const rows = (itemsResult?.results || []) as Record<string, unknown>[]

    const allLinks = (linksResult?.results || []) as EquipmentLink[]
    const linksByGegenstand = new Map<string, EquipmentLink[]>()
    for (const link of allLinks) {
      const gid = String(link.gegenstand_id)
      const existing = linksByGegenstand.get(gid) || []
      existing.push(link)
      linksByGegenstand.set(gid, existing)
    }

    const allSm = (smResult?.results || []) as { gegenstand_id: string; mitreisender_id: string }[]
    const smByGegenstand = new Map<string, string[]>()
    for (const row of allSm) {
      const gid = String(row.gegenstand_id)
      const existing = smByGegenstand.get(gid) || []
      existing.push(String(row.mitreisender_id))
      smByGegenstand.set(gid, existing)
    }

    const items: EquipmentItem[] = []
    for (const row of rows) {
      const id = String(row.id)
      const links = linksByGegenstand.get(id) || []
      const standard_mitreisende = smByGegenstand.get(id) || []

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
        erst_abreisetag_gepackt: !!row.erst_abreisetag_gepackt,
        mitreisenden_typ: String(row.mitreisenden_typ || 'pauschal') as 'pauschal' | 'alle' | 'ausgewaehlte',
        standard_mitreisende,
        in_pauschale_inbegriffen: !!(row.in_pauschale_inbegriffen ?? 0),
        mengenregel: parseRegel(row.mengenregel as string | null | undefined),
        tags: [],
        links,
        created_at: String(row.created_at || ''),
        anschaffungsdatum: optionalCalendarYmd(row.anschaffungsdatum),
        ausgemustert_am: optionalCalendarYmd(row.ausgemustert_am),
        ersetzt_durch_id: row.ersetzt_durch_id ? String(row.ersetzt_durch_id) : null,
      })
    }
    return items
  } catch (error) {
    console.error('Error fetching equipment items:', error)
    return []
  }
}

/**
 * Abrufen eines einzelnen Ausrüstungsgegenstands
 */
export async function getEquipmentItem(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<EquipmentItem | null> {
  try {
    const query = `
      SELECT 
        ag.*, 
        k.titel as kategorie_titel,
        hk.titel as hauptkategorie_titel,
        ${TRANSPORT_NAME_SQL} as transport_name
      FROM ausruestungsgegenstaende ag
      JOIN kategorien k ON ag.kategorie_id = k.id AND k.mandant_id = ag.mandant_id
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id AND hk.mandant_id = k.mandant_id
      LEFT JOIN transportmittel t ON ag.transport_id = t.id AND t.mandant_id = ag.mandant_id
      WHERE ag.id = ? AND ag.mandant_id = ?
    `
    const [itemRes, linksRes, smRes] = await db.batch([
      db.prepare(query).bind(id, mandantId),
      db
        .prepare(
          'SELECT id, gegenstand_id, url, created_at FROM ausruestungsgegenstaende_links WHERE gegenstand_id = ? AND mandant_id = ?'
        )
        .bind(id, mandantId),
      db
        .prepare(
          'SELECT mitreisender_id FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ? AND mandant_id = ?'
        )
        .bind(id, mandantId),
    ])
    const item = (itemRes?.results?.[0] ?? null) as (EquipmentItem & { mengenregel?: string | null }) | null
    if (!item) return null
    const links = { results: (linksRes?.results ?? []) as EquipmentLink[] }
    const standardMitreisende = { results: (smRes?.results ?? []) as { mitreisender_id: string }[] }
    
    
    return {
      ...item,
      in_pauschale_inbegriffen: !!(item.in_pauschale_inbegriffen ?? 0),
      mengenregel: parseRegel(item.mengenregel as string | null | undefined),
      links: links.results || [],
      standard_mitreisende: standardMitreisende.results?.map((m) => m.mitreisender_id) || [],
      anschaffungsdatum: optionalCalendarYmd(
        (item as EquipmentItem & { anschaffungsdatum?: unknown }).anschaffungsdatum
      ),
      ausgemustert_am: optionalCalendarYmd(
        (item as EquipmentItem & { ausgemustert_am?: unknown }).ausgemustert_am
      ),
      ersetzt_durch_id: item.ersetzt_durch_id ? String(item.ersetzt_durch_id) : null,
    }
  } catch (error) {
    console.error('Error fetching equipment item:', error)
    return null
  }
}

/**
 * Erstellen eines neuen Ausrüstungsgegenstands
 */
export async function createEquipmentItem(
  db: D1Database,
  mandantId: string,
  item: {
    was: string
    kategorie_id: string
    transport_id?: string | null
    einzelgewicht?: number
    standard_anzahl?: number
    status?: string
    details?: string
    is_standard?: boolean
    erst_abreisetag_gepackt?: boolean
    mitreisenden_typ?: 'pauschal' | 'alle' | 'ausgewaehlte'
    standard_mitreisende?: string[]
    in_pauschale_inbegriffen?: boolean
    mengenregel?: MengenRegel | null
    tags?: string[]
    links?: string[]
    anschaffungsdatum?: string | null
    ausgemustert_am?: string | null
    ersetzt_durch_id?: string | null
    /** Optional: Client-ID für Offline-Anlegen (sonst Server-UUID) */
    id?: string
  }
): Promise<EquipmentItem | null> {
  try {
    const id = item.id?.trim() || crypto.randomUUID()
    const status = item.status || 'Normal'
    const anschaffungsdatum = item.anschaffungsdatum
      ? normalizeCalendarDate(item.anschaffungsdatum)
      : null
    const ausgemustertAm =
      status === 'Ausgemustert'
        ? item.ausgemustert_am
          ? normalizeCalendarDate(item.ausgemustert_am)
          : todayInAppTimezone()
        : null
    const transportId = item.transport_id || null
    const ersetztDurchId = item.ersetzt_durch_id || null
    // Nur mit Kategorie, Transportmittel und Nachfolger aus dem eigenen Team
    const r = await db
      .prepare(
        `INSERT INTO ausruestungsgegenstaende
         (id, was, kategorie_id, transport_id, einzelgewicht, standard_anzahl, status, details, is_standard, erst_abreisetag_gepackt, mitreisenden_typ, in_pauschale_inbegriffen, mengenregel, anschaffungsdatum, ausgemustert_am, ersetzt_durch_id, mandant_id)
         SELECT ?, ?, k.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, k.mandant_id
         FROM kategorien k WHERE k.id = ? AND k.mandant_id = ? AND ${VERWEISE_IM_TEAM}`
      )
      .bind(
        id,
        item.was,
        transportId,
        item.einzelgewicht || 0,
        item.standard_anzahl || 1,
        status,
        item.details || '',
        item.is_standard ? 1 : 0,
        item.erst_abreisetag_gepackt ? 1 : 0,
        item.mitreisenden_typ || 'pauschal',
        item.in_pauschale_inbegriffen ? 1 : 0,
        serializeRegel(item.mengenregel),
        anschaffungsdatum,
        ausgemustertAm,
        ersetztDurchId,
        item.kategorie_id,
        mandantId,
        ...verweisBinds(mandantId, transportId, ersetztDurchId)
      )
      .run()
    if ((r.meta?.changes ?? 0) === 0) return null

    const kinder = kinderStatements(db, mandantId, id, item.links, item.standard_mitreisende, false)
    if (kinder.length > 0) await db.batch(kinder)

    if (item.tags && item.tags.length > 0) {
      await setTagsForEquipment(db, mandantId, id, item.tags)
    }

    return getEquipmentItem(db, mandantId, id)
  } catch (error) {
    console.error('Error creating equipment item:', error)
    return null
  }
}

/**
 * Aktualisieren eines Ausrüstungsgegenstands
 */
export async function updateEquipmentItem(
  db: D1Database,
  mandantId: string,
  id: string,
  updates: {
    was?: string
    kategorie_id?: string
    transport_id?: string | null
    einzelgewicht?: number
    standard_anzahl?: number
    status?: string
    details?: string
    is_standard?: boolean
    erst_abreisetag_gepackt?: boolean
    mitreisenden_typ?: 'pauschal' | 'alle' | 'ausgewaehlte'
    standard_mitreisende?: string[]
    in_pauschale_inbegriffen?: boolean
    mengenregel?: MengenRegel | null
    tags?: string[]
    links?: string[]
    anschaffungsdatum?: string | null
    ausgemustert_am?: string | null
    ersetzt_durch_id?: string | null
  }
): Promise<EquipmentItem | null> {
  try {
    const existing = await getEquipmentItem(db, mandantId, id)
    if (!existing) return null
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.was !== undefined) {
      fields.push('was = ?')
      values.push(updates.was)
    }
    if (updates.kategorie_id !== undefined) {
      fields.push('kategorie_id = ?')
      values.push(updates.kategorie_id)
    }
    if (updates.transport_id !== undefined) {
      fields.push('transport_id = ?')
      values.push(updates.transport_id)
    }
    if (updates.einzelgewicht !== undefined) {
      fields.push('einzelgewicht = ?')
      values.push(updates.einzelgewicht)
    }
    if (updates.standard_anzahl !== undefined) {
      fields.push('standard_anzahl = ?')
      values.push(updates.standard_anzahl)
    }
    if (updates.status !== undefined) {
      fields.push('status = ?')
      values.push(updates.status)
      if (updates.status === 'Ausgemustert') {
        const nextDate =
          updates.ausgemustert_am !== undefined && updates.ausgemustert_am
            ? normalizeCalendarDate(updates.ausgemustert_am)
            : existing?.status === 'Ausgemustert' && existing.ausgemustert_am
              ? existing.ausgemustert_am
              : todayInAppTimezone()
        fields.push('ausgemustert_am = ?')
        values.push(nextDate)
      } else {
        fields.push('ausgemustert_am = ?')
        values.push(null)
      }
    } else if (updates.ausgemustert_am !== undefined) {
      fields.push('ausgemustert_am = ?')
      values.push(
        updates.ausgemustert_am ? normalizeCalendarDate(updates.ausgemustert_am) : null
      )
    }
    if (updates.anschaffungsdatum !== undefined) {
      fields.push('anschaffungsdatum = ?')
      values.push(
        updates.anschaffungsdatum ? normalizeCalendarDate(updates.anschaffungsdatum) : null
      )
    }
    if (updates.ersetzt_durch_id !== undefined) {
      fields.push('ersetzt_durch_id = ?')
      values.push(updates.ersetzt_durch_id)
    }
    if (updates.details !== undefined) {
      fields.push('details = ?')
      values.push(updates.details)
    }
    if (updates.mitreisenden_typ !== undefined) {
      fields.push('mitreisenden_typ = ?')
      values.push(updates.mitreisenden_typ)
    }
    if (updates.is_standard !== undefined) {
      fields.push('is_standard = ?')
      values.push(updates.is_standard ? 1 : 0)
    }
    if (updates.erst_abreisetag_gepackt !== undefined) {
      fields.push('erst_abreisetag_gepackt = ?')
      values.push(updates.erst_abreisetag_gepackt ? 1 : 0)
    }
    if (updates.in_pauschale_inbegriffen !== undefined) {
      fields.push('in_pauschale_inbegriffen = ?')
      values.push(updates.in_pauschale_inbegriffen ? 1 : 0)
    }
    if (updates.mengenregel !== undefined) {
      fields.push('mengenregel = ?')
      values.push(serializeRegel(updates.mengenregel))
    }

    if (fields.length > 0) {
      // Neue Verweise nur aus dem eigenen Team (nicht übergebene bleiben unverändert → NULL-Prüfung)
      const transportId = updates.transport_id !== undefined ? updates.transport_id || null : null
      const ersetztDurchId = updates.ersetzt_durch_id !== undefined ? updates.ersetzt_durch_id || null : null
      const kategorieBedingung =
        updates.kategorie_id !== undefined
          ? 'AND EXISTS (SELECT 1 FROM kategorien k WHERE k.id = ? AND k.mandant_id = ?)'
          : ''
      values.push(id, mandantId, ...verweisBinds(mandantId, transportId, ersetztDurchId))
      if (updates.kategorie_id !== undefined) values.push(updates.kategorie_id, mandantId)
      const query = `UPDATE ausruestungsgegenstaende SET ${fields.join(', ')}
        WHERE id = ? AND mandant_id = ? AND ${VERWEISE_IM_TEAM} ${kategorieBedingung}`
      const r = await db.prepare(query).bind(...values).run()
      if ((r.meta?.changes ?? 0) === 0) return null
    }

    const kinder = kinderStatements(db, mandantId, id, updates.links, updates.standard_mitreisende, true)
    if (kinder.length > 0) await db.batch(kinder)

    if (updates.tags !== undefined) {
      await setTagsForEquipment(db, mandantId, id, updates.tags)
    }

    return getEquipmentItem(db, mandantId, id)
  } catch (error) {
    console.error('Error updating equipment item:', error)
    return null
  }
}

/** Packlisten-Vorlagen: alten Gegenstand durch Nachfolger ersetzen. */
export async function replaceEquipmentInVorlagen(
  db: D1Database,
  mandantId: string,
  sourceId: string,
  successorId: string
): Promise<void> {
  // Doppelte (Vorlage enthält schon den Nachfolger) zuerst entfernen, dann umhängen
  await db.batch([
    db
      .prepare(
        `DELETE FROM vorlagen_eintraege
         WHERE gegenstand_id = ? AND mandant_id = ?
           AND vorlage_id IN (SELECT vorlage_id FROM vorlagen_eintraege WHERE gegenstand_id = ? AND mandant_id = ?)`
      )
      .bind(successorId, mandantId, sourceId, mandantId),
    db
      .prepare('UPDATE vorlagen_eintraege SET gegenstand_id = ? WHERE gegenstand_id = ? AND mandant_id = ?')
      .bind(successorId, sourceId, mandantId),
  ])
}

/**
 * Packlisten zukünftiger Urlaube: alten Gegenstand durch Nachfolger ersetzen.
 * Beendete Urlaube bleiben unverändert. Gibt die betroffenen Urlaub-IDs zurück.
 */
export async function replaceEquipmentInFuturePacklisten(
  db: D1Database,
  mandantId: string,
  sourceId: string,
  successorId: string
): Promise<string[]> {
  if (!sourceId || !successorId || sourceId === successorId) return []
  const todayYmd = todayInAppTimezone()
  const rows = await db
    .prepare(
      `SELECT pe.id AS eintrag_id, pe.packliste_id, p.urlaub_id,
              u.startdatum, u.abfahrtdatum, u.enddatum
       FROM packlisten_eintraege pe
       INNER JOIN packlisten p ON p.id = pe.packliste_id AND p.mandant_id = pe.mandant_id
       INNER JOIN urlaube u ON u.id = p.urlaub_id AND u.mandant_id = p.mandant_id
       WHERE pe.gegenstand_id = ? AND pe.mandant_id = ?`
    )
    .bind(sourceId, mandantId)
    .all<{
      eintrag_id: string
      packliste_id: string
      urlaub_id: string
      startdatum: string
      abfahrtdatum: string | null
      enddatum: string | null
    }>()

  const affectedVacationIds: string[] = []
  for (const row of rows.results || []) {
    if (!isFutureVacationForEquipmentReplace(row, todayYmd)) continue
    await db.batch([
      db
        .prepare('DELETE FROM packlisten_eintraege WHERE packliste_id = ? AND gegenstand_id = ? AND mandant_id = ?')
        .bind(row.packliste_id, successorId, mandantId),
      db
        .prepare(
          `UPDATE packlisten_eintraege SET gegenstand_id = ?, updated_at = datetime('now')
           WHERE id = ? AND mandant_id = ?`
        )
        .bind(successorId, row.eintrag_id, mandantId),
    ])
    affectedVacationIds.push(row.urlaub_id)
  }
  return affectedVacationIds
}

/**
 * Temporäre Packlisteneinträge (gleicher Name + Kategorie) auf zukünftigen Urlauben
 * durch einen neu angelegten Ausrüstungsgegenstand ersetzen.
 * Vergangene Urlaube bleiben unverändert. Gibt betroffene Urlaub-IDs zurück.
 */
export async function replaceTemporaryWithEquipmentInFuturePacklisten(
  db: D1Database,
  mandantId: string,
  was: string,
  kategorieId: string,
  gegenstandId: string
): Promise<string[]> {
  const trimmedWas = was.trim()
  const trimmedKat = kategorieId.trim()
  if (!trimmedWas || !trimmedKat || !gegenstandId.trim()) return []

  const todayYmd = todayInAppTimezone()
  const rows = await db
    .prepare(
      `SELECT pet.id AS eintrag_id, pet.packliste_id, pet.anzahl, pet.bemerkung, pet.transport_id,
              pet.gepackt, pet.gepackt_vorgemerkt, pet.gepackt_vorgemerkt_durch,
              pet.pauschal_gruppen_modus, pet.verantwortliche_gruppe_id,
              p.urlaub_id, u.startdatum, u.abfahrtdatum, u.enddatum
       FROM packlisten_eintraege_temporaer pet
       INNER JOIN packlisten p ON p.id = pet.packliste_id AND p.mandant_id = pet.mandant_id
       INNER JOIN urlaube u ON u.id = p.urlaub_id AND u.mandant_id = p.mandant_id
       WHERE lower(trim(pet.was)) = lower(?) AND pet.kategorie_id = ? AND pet.mandant_id = ?`
    )
    .bind(trimmedWas, trimmedKat, mandantId)
    .all<{
      eintrag_id: string
      packliste_id: string
      anzahl: number
      bemerkung: string | null
      transport_id: string | null
      gepackt: number
      gepackt_vorgemerkt: number
      gepackt_vorgemerkt_durch: string | null
      pauschal_gruppen_modus: string | null
      verantwortliche_gruppe_id: string | null
      urlaub_id: string
      startdatum: string
      abfahrtdatum: string | null
      enddatum: string | null
    }>()

  const affectedVacationIds: string[] = []
  const seenVacations = new Set<string>()

  for (const row of rows.results || []) {
    if (!isFutureVacationForEquipmentReplace(row, todayYmd)) continue

    const existing = await db
      .prepare(
        'SELECT id FROM packlisten_eintraege WHERE packliste_id = ? AND gegenstand_id = ? AND mandant_id = ? LIMIT 1'
      )
      .bind(row.packliste_id, gegenstandId, mandantId)
      .first<{ id: string }>()

    if (existing) {
      await db
        .prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ? AND mandant_id = ?')
        .bind(row.eintrag_id, mandantId)
        .run()
    } else {
      const newId = crypto.randomUUID()
      const modus = row.pauschal_gruppen_modus || 'einmal'
      await db
        .prepare(
          `INSERT INTO packlisten_eintraege
           (id, packliste_id, gegenstand_id, anzahl, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch,
            bemerkung, transport_id, pauschal_gruppen_modus, verantwortliche_gruppe_id, mandant_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          newId,
          row.packliste_id,
          gegenstandId,
          row.anzahl ?? 1,
          row.gepackt ? 1 : 0,
          row.gepackt_vorgemerkt ? 1 : 0,
          row.gepackt_vorgemerkt_durch ?? null,
          row.bemerkung ?? null,
          row.transport_id ?? null,
          modus,
          row.verantwortliche_gruppe_id ?? null,
          mandantId
        )
        .run()

      const mitRows = await db
        .prepare(
          `SELECT mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override
           FROM packlisten_eintrag_mitreisende_temporaer
           WHERE packlisten_eintrag_id = ? AND mandant_id = ?`
        )
        .bind(row.eintrag_id, mandantId)
        .all<{
          mitreisender_id: string
          gepackt: number
          gepackt_vorgemerkt: number
          anzahl: number | null
          transport_id: string | null
          einzelgewicht_override: number | null
        }>()

      for (const m of mitRows.results || []) {
        await db
          .prepare(
            `INSERT OR IGNORE INTO packlisten_eintrag_mitreisende
             (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override, mandant_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            newId,
            m.mitreisender_id,
            m.gepackt ? 1 : 0,
            m.gepackt_vorgemerkt ? 1 : 0,
            m.anzahl ?? null,
            m.transport_id ?? null,
            m.einzelgewicht_override ?? null,
            mandantId
          )
          .run()
      }

      const grpRows = await db
        .prepare(
          `SELECT gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl
           FROM packlisten_eintrag_gruppen_temporaer
           WHERE packlisten_eintrag_id = ? AND mandant_id = ?`
        )
        .bind(row.eintrag_id, mandantId)
        .all<{
          gruppe_id: string
          gepackt: number
          gepackt_vorgemerkt: number
          gepackt_vorgemerkt_durch: string | null
          anzahl: number
        }>()

      for (const g of grpRows.results || []) {
        await db
          .prepare(
            `INSERT OR IGNORE INTO packlisten_eintrag_gruppen
             (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl, mandant_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            newId,
            g.gruppe_id,
            g.gepackt ? 1 : 0,
            g.gepackt_vorgemerkt ? 1 : 0,
            g.gepackt_vorgemerkt_durch ?? null,
            g.anzahl ?? 1,
            mandantId
          )
          .run()
      }

      await db
        .prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ? AND mandant_id = ?')
        .bind(row.eintrag_id, mandantId)
        .run()
    }

    if (!seenVacations.has(row.urlaub_id)) {
      seenVacations.add(row.urlaub_id)
      affectedVacationIds.push(row.urlaub_id)
    }
  }

  return affectedVacationIds
}

/**
 * Löschen eines Ausrüstungsgegenstands
 */
export async function deleteEquipmentItem(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    // Zuerst alle Packlisten-Einträge des Teams für diesen Gegenstand löschen
    await db
      .prepare('DELETE FROM packlisten_eintraege WHERE gegenstand_id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()

    // Dann den Gegenstand selbst löschen
    const r = await db
      .prepare('DELETE FROM ausruestungsgegenstaende WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()

    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting equipment item:', error)
    return false
  }
}
