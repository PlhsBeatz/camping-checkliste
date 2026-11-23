/**
 * Ausrüstung (Gegenstände)
 */

import type { D1Database } from '@cloudflare/workers-types'
import { normalizeCalendarDate, todayInAppTimezone } from '../app-timezone'
import { isFutureVacationForEquipmentReplace, optionalCalendarYmd } from '../equipment-lifecycle'
import { type MengenRegel, parseRegel, serializeRegel } from '../packing-quantity'
import { setTagsForEquipment } from './tags'
import type { EquipmentItem, EquipmentLink } from './types'

/**
 * Abrufen aller Ausrüstungsgegenstände
 * Batch-Loading für Links, Standard-Mitreisende (kein N+1)
 */
export async function getEquipmentItems(db: D1Database): Promise<EquipmentItem[]> {
  try {
    const query = `
      SELECT 
        ag.*, 
        k.titel as kategorie_titel,
        hk.titel as hauptkategorie_titel,
        t.name as transport_name
      FROM ausruestungsgegenstaende ag
      JOIN kategorien k ON ag.kategorie_id = k.id
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      LEFT JOIN transportmittel t ON ag.transport_id = t.id
      ORDER BY hk.reihenfolge, k.reihenfolge, ag.was
    `
    const itemsResult = await db.prepare(query).all<Record<string, unknown>>()
    const rows = itemsResult.results || []

    // Batch: Alle Links und Standard-Mitreisende in je einer Query laden
    const linksResult = await db
      .prepare('SELECT * FROM ausruestungsgegenstaende_links')
      .all<EquipmentLink>()
    const allLinks = linksResult.results || []
    const linksByGegenstand = new Map<string, EquipmentLink[]>()
    for (const link of allLinks) {
      const gid = String(link.gegenstand_id)
      const existing = linksByGegenstand.get(gid) || []
      existing.push(link)
      linksByGegenstand.set(gid, existing)
    }

    const smResult = await db
      .prepare('SELECT gegenstand_id, mitreisender_id FROM ausruestungsgegenstaende_standard_mitreisende')
      .all<{ gegenstand_id: string; mitreisender_id: string }>()
    const allSm = smResult.results || []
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
export async function getEquipmentItem(db: D1Database, id: string): Promise<EquipmentItem | null> {
  try {
    const query = `
      SELECT 
        ag.*, 
        k.titel as kategorie_titel,
        hk.titel as hauptkategorie_titel,
        t.name as transport_name
      FROM ausruestungsgegenstaende ag
      JOIN kategorien k ON ag.kategorie_id = k.id
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      LEFT JOIN transportmittel t ON ag.transport_id = t.id
      WHERE ag.id = ?
    `
    const item = await db.prepare(query).bind(id).first<EquipmentItem & { mengenregel?: string | null }>()
    if (!item) return null
    
    // Fetch links for this equipment item
    const links = await db.prepare(
      'SELECT * FROM ausruestungsgegenstaende_links WHERE gegenstand_id = ?'
    ).bind(id).all<EquipmentLink>()
    
    // Fetch standard mitreisende for this equipment item
    const standardMitreisende = await db.prepare(
      'SELECT mitreisender_id FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ?'
    ).bind(id).all<{ mitreisender_id: string }>()
    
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
    await db
      .prepare(
        `INSERT INTO ausruestungsgegenstaende 
         (id, was, kategorie_id, transport_id, einzelgewicht, standard_anzahl, status, details, is_standard, erst_abreisetag_gepackt, mitreisenden_typ, in_pauschale_inbegriffen, mengenregel, anschaffungsdatum, ausgemustert_am, ersetzt_durch_id) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        item.was,
        item.kategorie_id,
        item.transport_id || null,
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
        item.ersetzt_durch_id || null
      )
      .run()

    // Insert links if provided
    if (item.links && item.links.length > 0) {
      for (const url of item.links) {
        const linkId = crypto.randomUUID()
        await db.prepare(
          'INSERT INTO ausruestungsgegenstaende_links (id, gegenstand_id, url) VALUES (?, ?, ?)'
        ).bind(linkId, id, url).run()
      }
    }

    // Insert standard mitreisende if provided
    if (item.standard_mitreisende && item.standard_mitreisende.length > 0) {
      for (const mitreisenderId of item.standard_mitreisende) {
        await db.prepare(
          'INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id) VALUES (?, ?)'
        ).bind(id, mitreisenderId).run()
      }
    }

    // Insert tags if provided
    if (item.tags && item.tags.length > 0) {
      await setTagsForEquipment(db, id, item.tags)
    }

    return getEquipmentItem(db, id)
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
    const existing = await getEquipmentItem(db, id)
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
      values.push(id)
      const query = `UPDATE ausruestungsgegenstaende SET ${fields.join(', ')} WHERE id = ?`
      await db.prepare(query).bind(...values).run()
    }

    // Update links if provided
    if (updates.links !== undefined) {
      // Delete existing links
      await db.prepare('DELETE FROM ausruestungsgegenstaende_links WHERE gegenstand_id = ?').bind(id).run()
      
      // Insert new links
      if (updates.links.length > 0) {
        for (const url of updates.links) {
          const linkId = crypto.randomUUID()
          await db.prepare(
            'INSERT INTO ausruestungsgegenstaende_links (id, gegenstand_id, url) VALUES (?, ?, ?)'
          ).bind(linkId, id, url).run()
        }
      }
    }

    // Update standard mitreisende if provided
    if (updates.standard_mitreisende !== undefined) {
      // Delete existing standard mitreisende
      await db.prepare('DELETE FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ?').bind(id).run()
      
      // Insert new standard mitreisende
      if (updates.standard_mitreisende.length > 0) {
        for (const mitreisenderId of updates.standard_mitreisende) {
          await db.prepare(
            'INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id) VALUES (?, ?)'
          ).bind(id, mitreisenderId).run()
        }
      }
    }

    // Update tags if provided
    if (updates.tags !== undefined) {
      await setTagsForEquipment(db, id, updates.tags)
    }

    return getEquipmentItem(db, id)
  } catch (error) {
    console.error('Error updating equipment item:', error)
    return null
  }
}

/** Packlisten-Vorlagen: alten Gegenstand durch Nachfolger ersetzen. */
export async function replaceEquipmentInVorlagen(
  db: D1Database,
  sourceId: string,
  successorId: string
): Promise<void> {
  const rows = await db
    .prepare('SELECT vorlage_id FROM vorlagen_eintraege WHERE gegenstand_id = ?')
    .bind(sourceId)
    .all<{ vorlage_id: string }>()
  for (const row of rows.results || []) {
    await db
      .prepare('DELETE FROM vorlagen_eintraege WHERE vorlage_id = ? AND gegenstand_id = ?')
      .bind(row.vorlage_id, successorId)
      .run()
  }
  await db
    .prepare('UPDATE vorlagen_eintraege SET gegenstand_id = ? WHERE gegenstand_id = ?')
    .bind(successorId, sourceId)
    .run()
}

/**
 * Packlisten zukünftiger Urlaube: alten Gegenstand durch Nachfolger ersetzen.
 * Beendete Urlaube bleiben unverändert. Gibt die betroffenen Urlaub-IDs zurück.
 */
export async function replaceEquipmentInFuturePacklisten(
  db: D1Database,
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
       INNER JOIN packlisten p ON p.id = pe.packliste_id
       INNER JOIN urlaube u ON u.id = p.urlaub_id
       WHERE pe.gegenstand_id = ?`
    )
    .bind(sourceId)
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
    await db
      .prepare('DELETE FROM packlisten_eintraege WHERE packliste_id = ? AND gegenstand_id = ?')
      .bind(row.packliste_id, successorId)
      .run()
    await db
      .prepare(
        `UPDATE packlisten_eintraege SET gegenstand_id = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .bind(successorId, row.eintrag_id)
      .run()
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
       INNER JOIN packlisten p ON p.id = pet.packliste_id
       INNER JOIN urlaube u ON u.id = p.urlaub_id
       WHERE lower(trim(pet.was)) = lower(?) AND pet.kategorie_id = ?`
    )
    .bind(trimmedWas, trimmedKat)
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
        'SELECT id FROM packlisten_eintraege WHERE packliste_id = ? AND gegenstand_id = ? LIMIT 1'
      )
      .bind(row.packliste_id, gegenstandId)
      .first<{ id: string }>()

    if (existing) {
      await db
        .prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ?')
        .bind(row.eintrag_id)
        .run()
    } else {
      const newId = crypto.randomUUID()
      const modus = row.pauschal_gruppen_modus || 'einmal'
      await db
        .prepare(
          `INSERT INTO packlisten_eintraege
           (id, packliste_id, gegenstand_id, anzahl, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch,
            bemerkung, transport_id, pauschal_gruppen_modus, verantwortliche_gruppe_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
          row.verantwortliche_gruppe_id ?? null
        )
        .run()

      const mitRows = await db
        .prepare(
          `SELECT mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override
           FROM packlisten_eintrag_mitreisende_temporaer
           WHERE packlisten_eintrag_id = ?`
        )
        .bind(row.eintrag_id)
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
             (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            newId,
            m.mitreisender_id,
            m.gepackt ? 1 : 0,
            m.gepackt_vorgemerkt ? 1 : 0,
            m.anzahl ?? null,
            m.transport_id ?? null,
            m.einzelgewicht_override ?? null
          )
          .run()
      }

      const grpRows = await db
        .prepare(
          `SELECT gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl
           FROM packlisten_eintrag_gruppen_temporaer
           WHERE packlisten_eintrag_id = ?`
        )
        .bind(row.eintrag_id)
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
             (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            newId,
            g.gruppe_id,
            g.gepackt ? 1 : 0,
            g.gepackt_vorgemerkt ? 1 : 0,
            g.gepackt_vorgemerkt_durch ?? null,
            g.anzahl ?? 1
          )
          .run()
      }

      await db
        .prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ?')
        .bind(row.eintrag_id)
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
export async function deleteEquipmentItem(db: D1Database, id: string): Promise<boolean> {
  try {
    // Zuerst alle Packlisten-Einträge für diesen Gegenstand löschen
    await db.prepare('DELETE FROM packlisten_eintraege WHERE gegenstand_id = ?').bind(id).run()

    // Dann den Gegenstand selbst löschen
    await db.prepare('DELETE FROM ausruestungsgegenstaende WHERE id = ?').bind(id).run()

    return true
  } catch (error) {
    console.error('Error deleting equipment item:', error)
    return false
  }
}

/**
 * CSV-Import (#257): viele Gegenstände in einem D1-Batch anlegen (ein Roundtrip).
 * Unbekannte Kategorie-IDs werden vorher verworfen; liefert die Anzahl angelegter Zeilen.
 */
export async function importEquipmentItems(
  db: D1Database,
  items: Array<{
    was: string
    kategorie_id: string
    einzelgewicht?: number
    standard_anzahl?: number
    details?: string
    status?: string
  }>
): Promise<{ created: number; skippedUnknownCategory: number }> {
  if (items.length === 0) return { created: 0, skippedUnknownCategory: 0 }
  const kategorieIds = [...new Set(items.map((i) => i.kategorie_id))]
  const placeholders = kategorieIds.map(() => '?').join(',')
  const known = await db
    .prepare(`SELECT id FROM kategorien WHERE id IN (${placeholders})`)
    .bind(...kategorieIds)
    .all<{ id: string }>()
  const knownIds = new Set((known.results ?? []).map((r) => r.id))
  const valid = items.filter((i) => knownIds.has(i.kategorie_id))
  if (valid.length === 0) return { created: 0, skippedUnknownCategory: items.length }

  const today = todayInAppTimezone()
  const stmt = db.prepare(
    `INSERT INTO ausruestungsgegenstaende
     (id, was, kategorie_id, einzelgewicht, standard_anzahl, status, details, ausgemustert_am)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
  await db.batch(
    valid.map((i) => {
      const status = i.status || 'Normal'
      return stmt.bind(
        crypto.randomUUID(),
        i.was.trim(),
        i.kategorie_id,
        i.einzelgewicht ?? 0,
        i.standard_anzahl ?? 1,
        status,
        i.details ?? '',
        status === 'Ausgemustert' ? today : null
      )
    })
  )
  return { created: valid.length, skippedUnknownCategory: items.length - valid.length }
}
