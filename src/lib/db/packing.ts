/**
 * Packlisten-Einträge und Pauschal-Gruppen
 *
 * Mandantenfähig (#403): Funktionen bekommen das aktive Team (`mandantId`) und filtern Packlisten,
 * Einträge und deren Zuordnungen danach. Fremde IDs verhalten sich wie unbekannte. Neue Einträge
 * erben das Team der Packliste, Zuordnungen das Team des geprüften Eintrags.
 */

import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { resolveVacationPackTransportId } from '../transport-types'
import { getD1TableColumnNames } from './client'
import { packEintragArt } from './packing-mitreisende'
import {
  getTransportVehicles,
  getVacationTransportIds,
  resolvePackTransportForPackliste,
} from './transport'
import { TRANSPORT_NAME_SQL } from './transport-name'
import type { PackingItem, PackingItemGruppe, PauschalGruppenModus } from './types'

/**
 * Abrufen aller Packartikel für eine Urlaubsreise
 * Batch-Loading für Mitreisende via Subquery (nur 1 Parameter – D1-Limit 100)
 */
function parsePauschalGruppenModus(raw: unknown): PauschalGruppenModus {
  const s = raw != null ? String(raw) : 'einmal'
  if (s === 'offen' || s === 'pro_gruppe' || s === 'ausgewaehlte_gruppen') return s
  return 'einmal'
}

async function loadPackingItemGruppenForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  tempOnly: boolean
): Promise<Map<string, PackingItemGruppe[]>> {
  const map = new Map<string, PackingItemGruppe[]>()
  try {
    const table = tempOnly ? 'packlisten_eintrag_gruppen_temporaer' : 'packlisten_eintrag_gruppen'
    const eintragTable = tempOnly ? 'packlisten_eintraege_temporaer' : 'packlisten_eintraege'
    const joinClause = `JOIN packlisten p ON pe.packliste_id = p.id AND p.urlaub_id = ? AND p.mandant_id = ?`

    const q = `
      SELECT peg.id, peg.packlisten_eintrag_id, peg.gruppe_id, mg.name AS gruppe_name,
             peg.gepackt, peg.gepackt_vorgemerkt, peg.gepackt_vorgemerkt_durch, peg.anzahl
      FROM ${table} peg
      JOIN ${eintragTable} pe ON peg.packlisten_eintrag_id = pe.id
      ${joinClause}
      JOIN mitreisenden_gruppe mg ON peg.gruppe_id = mg.id
      WHERE pe.mandant_id = p.mandant_id AND peg.mandant_id = p.mandant_id
      ORDER BY peg.packlisten_eintrag_id, mg.name
    `
    const result = await db.prepare(q).bind(vacationId, mandantId).all<Record<string, unknown>>()
    for (const row of result.results ?? []) {
      const eid = String(row.packlisten_eintrag_id)
      const arr = map.get(eid) ?? []
      arr.push({
        id: String(row.id),
        gruppe_id: String(row.gruppe_id),
        gruppe_name: row.gruppe_name ? String(row.gruppe_name) : undefined,
        gepackt: !!row.gepackt,
        gepackt_vorgemerkt: !!row.gepackt_vorgemerkt,
        gepackt_vorgemerkt_durch: row.gepackt_vorgemerkt_durch as string | null | undefined,
        anzahl: row.anzahl != null ? Number(row.anzahl) : 1,
      })
      map.set(eid, arr)
    }
  } catch {
    /* Tabelle noch nicht migriert */
  }
  return map
}

export interface SetPauschalGruppenInput {
  pauschalGruppenModus: PauschalGruppenModus
  verantwortlicheGruppeId?: string | null
  gruppeIds?: string[]
}

export async function setPauschalGruppenAssignment(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string,
  input: SetPauschalGruppenInput,
  vacationGruppeIds: string[]
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packlistenEintragId)
    if (!art) return false
    const temp = art === 'temporaer'
    const peTable = temp ? 'packlisten_eintraege_temporaer' : 'packlisten_eintraege'
    const pegTable = temp ? 'packlisten_eintrag_gruppen_temporaer' : 'packlisten_eintrag_gruppen'

    const modus = input.pauschalGruppenModus
    let verantwortliche: string | null = null
    let gruppeIds: string[] = []

    if (modus === 'einmal') {
      verantwortliche = input.verantwortlicheGruppeId ?? null
    } else if (modus === 'pro_gruppe') {
      gruppeIds = [...vacationGruppeIds]
    } else if (modus === 'ausgewaehlte_gruppen') {
      gruppeIds = (input.gruppeIds ?? []).filter((id) => vacationGruppeIds.includes(id))
    }

    await db
      .prepare(
        `UPDATE ${peTable} SET pauschal_gruppen_modus = ?, verantwortliche_gruppe_id = ?, updated_at = datetime('now')
         WHERE id = ? AND mandant_id = ?`
      )
      .bind(modus, verantwortliche, packlistenEintragId, mandantId)
      .run()

    let itemRow: { gepackt: number; gepackt_vorgemerkt: number; status: string | null } | null = null
    let existingByGruppe = new Map<
      string,
      { gruppe_id: string; gepackt: number; gepackt_vorgemerkt: number }
    >()

    if (modus === 'pro_gruppe' || modus === 'ausgewaehlte_gruppen') {
      itemRow = await db
        .prepare(
          temp
            ? `SELECT pe.gepackt, pe.gepackt_vorgemerkt, CAST(NULL AS TEXT) AS status FROM ${peTable} pe
               WHERE pe.id = ? AND pe.mandant_id = ?`
            : `SELECT pe.gepackt, pe.gepackt_vorgemerkt, ag.status FROM ${peTable} pe
               LEFT JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
               WHERE pe.id = ? AND pe.mandant_id = ?`
        )
        .bind(packlistenEintragId, mandantId)
        .first<{ gepackt: number; gepackt_vorgemerkt: number; status: string | null }>()

      const existingRows = await db
        .prepare(
          `SELECT gruppe_id, gepackt, gepackt_vorgemerkt FROM ${pegTable}
           WHERE packlisten_eintrag_id = ? AND mandant_id = ?`
        )
        .bind(packlistenEintragId, mandantId)
        .all<{ gruppe_id: string; gepackt: number; gepackt_vorgemerkt: number }>()

      existingByGruppe = new Map(
        (existingRows.results ?? []).map((r) => [String(r.gruppe_id), r])
      )
    }

    await db
      .prepare(`DELETE FROM ${pegTable} WHERE packlisten_eintrag_id = ? AND mandant_id = ?`)
      .bind(packlistenEintragId, mandantId)
      .run()

    if (modus === 'pro_gruppe' || modus === 'ausgewaehlte_gruppen') {
      const inheritPacked = !!itemRow?.gepackt
      const inheritVorgemerkt = !inheritPacked && !!itemRow?.gepackt_vorgemerkt

      for (const gid of gruppeIds) {
        const prev = existingByGruppe.get(gid)
        const gepackt = prev ? !!prev.gepackt : inheritPacked
        const vorgemerkt = prev ? !!prev.gepackt_vorgemerkt : inheritVorgemerkt
        await db
          .prepare(
            `INSERT INTO ${pegTable} (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, anzahl, mandant_id)
             VALUES (?, ?, ?, ?, ?, 1, ?)`
          )
          .bind(
            crypto.randomUUID(),
            packlistenEintragId,
            gid,
            gepackt ? 1 : 0,
            vorgemerkt ? 1 : 0,
            mandantId
          )
          .run()
      }
    }

    return true
  } catch (error) {
    console.error('Error setPauschalGruppenAssignment:', error)
    return false
  }
}

export async function togglePackingItemForGruppe(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string,
  gruppeId: string,
  gepackt: boolean
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packlistenEintragId)
    if (!art) return false
    const pegTable = art === 'temporaer' ? 'packlisten_eintrag_gruppen_temporaer' : 'packlisten_eintrag_gruppen'

    const existing = await db
      .prepare(
        `SELECT gepackt FROM ${pegTable} WHERE packlisten_eintrag_id = ? AND gruppe_id = ? AND mandant_id = ?`
      )
      .bind(packlistenEintragId, gruppeId, mandantId)
      .first<{ gepackt: number }>()

    if (existing) {
      await db
        .prepare(
          `UPDATE ${pegTable} SET gepackt = ?, gepackt_vorgemerkt = 0, updated_at = datetime('now')
           WHERE packlisten_eintrag_id = ? AND gruppe_id = ? AND mandant_id = ?`
        )
        .bind(gepackt ? 1 : 0, packlistenEintragId, gruppeId, mandantId)
        .run()
    } else {
      await db
        .prepare(
          `INSERT INTO ${pegTable} (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, anzahl, mandant_id)
           VALUES (?, ?, ?, ?, 0, 1, ?)`
        )
        .bind(crypto.randomUUID(), packlistenEintragId, gruppeId, gepackt ? 1 : 0, mandantId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error togglePackingItemForGruppe:', error)
    return false
  }
}

export async function togglePackingItemVorgemerktForGruppe(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string,
  gruppeId: string,
  vorgemerkt: boolean,
  durch?: string | null
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packlistenEintragId)
    if (!art) return false
    const pegTable = art === 'temporaer' ? 'packlisten_eintrag_gruppen_temporaer' : 'packlisten_eintrag_gruppen'

    const existing = await db
      .prepare(
        `SELECT gepackt FROM ${pegTable} WHERE packlisten_eintrag_id = ? AND gruppe_id = ? AND mandant_id = ?`
      )
      .bind(packlistenEintragId, gruppeId, mandantId)
      .first<{ gepackt: number }>()

    if (existing) {
      await db
        .prepare(
          `UPDATE ${pegTable} SET gepackt_vorgemerkt = ?, gepackt_vorgemerkt_durch = ?, updated_at = datetime('now')
           WHERE packlisten_eintrag_id = ? AND gruppe_id = ? AND mandant_id = ?`
        )
        .bind(vorgemerkt ? 1 : 0, durch ?? null, packlistenEintragId, gruppeId, mandantId)
        .run()
    } else {
      await db
        .prepare(
          `INSERT INTO ${pegTable}
           (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl, mandant_id)
           VALUES (?, ?, ?, 0, ?, ?, 1, ?)`
        )
        .bind(crypto.randomUUID(), packlistenEintragId, gruppeId, vorgemerkt ? 1 : 0, durch ?? null, mandantId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error togglePackingItemVorgemerktForGruppe:', error)
    return false
  }
}

export async function getPackingItems(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<PackingItem[]> {
  try {
    /**
     * LEFT JOIN auf Ausrüstung/Kategorien: fehlende `ausruestungsgegenstaende`-Zeilen (z. B. nach
     * Teilimport) würden mit INNER JOIN die gesamte Packliste „leer“ machen, obwohl
     * `packlisten_eintraege` Daten hat.
     * Ausgemusterte Gegenstände, die bereits auf der Liste stehen, bleiben sichtbar.
     * Nur „Fest Installiert“ wird ausgeblendet (fest verbaut, immer dabei).
     */
    const query = `
      SELECT 
        pe.id, pe.packliste_id, pe.gegenstand_id, pe.anzahl, pe.gepackt, pe.gepackt_vorgemerkt, pe.gepackt_vorgemerkt_durch, pe.bemerkung, pe.transport_id,
        pe.pauschal_gruppen_modus, pe.verantwortliche_gruppe_id,
        vg.name AS verantwortliche_gruppe_name,
        CASE WHEN ag.id IS NULL
          THEN '(Gegenstand fehlt in Ausrüstung — Zeile ' || pe.id || ', Ausrüstung ' || pe.gegenstand_id || ')'
          ELSE ag.was END AS was,
        COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) AS einzelgewicht,
        pe.einzelgewicht_override AS einzelgewicht_override,
        ag.einzelgewicht AS ausruestung_einzelgewicht, ag.details AS details,
        COALESCE(ag.mitreisenden_typ, 'pauschal') AS mitreisenden_typ,
        TRIM(COALESCE(ag.status, 'Normal')) AS ausruestung_status,
        ag.ersetzt_durch_id AS ersetzt_durch_id,
        succ.was AS ersetzt_durch_was,
        ag.erst_abreisetag_gepackt AS erst_abreisetag_gepackt,
        COALESCE(k.titel, '—') AS kategorie,
        COALESCE(hk.titel, '—') AS hauptkategorie,
        hk.reihenfolge AS hk_reihenfolge,
        k.reihenfolge AS k_reihenfolge,
        ${TRANSPORT_NAME_SQL} AS transport_name,
        pe.created_at
      FROM packlisten_eintraege pe
      JOIN packlisten p ON pe.packliste_id = p.id
      LEFT JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
      LEFT JOIN ausruestungsgegenstaende succ
        ON succ.id = ag.ersetzt_durch_id
       AND TRIM(COALESCE(succ.status, 'Normal')) IN ('Normal', 'Immer gepackt')
      LEFT JOIN kategorien k ON ag.kategorie_id = k.id
      LEFT JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      LEFT JOIN transportmittel t ON pe.transport_id = t.id AND t.mandant_id = pe.mandant_id
      LEFT JOIN mitreisenden_gruppe vg ON pe.verantwortliche_gruppe_id = vg.id
      WHERE p.urlaub_id = ? AND p.mandant_id = ? AND pe.mandant_id = p.mandant_id
        AND (
          ag.id IS NULL
          OR TRIM(COALESCE(ag.status, 'Normal')) != 'Fest Installiert'
        )
      ORDER BY COALESCE(hk.reihenfolge, 9999), COALESCE(k.reihenfolge, 9999), was
    `
    const result = await db.prepare(query).bind(vacationId, mandantId).all<Record<string, unknown>>()
    const rows = result.results || []

    const pemCols = await getD1TableColumnNames(db, 'packlisten_eintrag_mitreisende')
    const pemAnzahlSelect = pemCols.has('anzahl') ? 'pem.anzahl' : 'CAST(NULL AS INTEGER) AS anzahl'
    const pemGewichtSelect = pemCols.has('einzelgewicht_override')
      ? 'pem.einzelgewicht_override'
      : 'CAST(NULL AS REAL) AS einzelgewicht_override'

    // Batch: alle Mitreisende für diese Urlaubs-Packliste in einer Query (Subquery, kein IN mit vielen IDs)
    const mitQuery = `
      SELECT pem.packlisten_eintrag_id, pem.mitreisender_id, m.name as mitreisender_name, pem.gepackt, pem.gepackt_vorgemerkt, ${pemAnzahlSelect}, ${pemGewichtSelect}, pem.transport_id as pem_transport_id, ${TRANSPORT_NAME_SQL} as pem_transport_name
      FROM packlisten_eintrag_mitreisende pem
      JOIN mitreisende m ON pem.mitreisender_id = m.id
      LEFT JOIN transportmittel t ON pem.transport_id = t.id AND t.mandant_id = pem.mandant_id
      WHERE pem.mandant_id = ? AND pem.packlisten_eintrag_id IN (
        SELECT pe.id FROM packlisten_eintraege pe
        JOIN packlisten p ON pe.packliste_id = p.id
        WHERE p.urlaub_id = ? AND p.mandant_id = ?
      )
      ORDER BY pem.packlisten_eintrag_id, m.name
    `
    const mitResult = await db.prepare(mitQuery).bind(mandantId, vacationId, mandantId).all<{
      packlisten_eintrag_id: string
      mitreisender_id: string
      mitreisender_name: string
      gepackt: number
      gepackt_vorgemerkt?: number
      anzahl?: number | null
      einzelgewicht_override?: number | null
      pem_transport_id?: string | null
      pem_transport_name?: string | null
    }>()
    const mitRows = mitResult.results || []
    const mitreisendeByEintrag = new Map<string, Array<{ mitreisender_id: string; mitreisender_name: string; gepackt: boolean; gepackt_vorgemerkt?: boolean; anzahl?: number; einzelgewicht_override?: number | null; transport_id?: string | null; transport_name?: string }>>()
    for (const m of mitRows) {
      const eid = String(m.packlisten_eintrag_id)
      const arr = mitreisendeByEintrag.get(eid) || []
      arr.push({
        mitreisender_id: String(m.mitreisender_id),
        mitreisender_name: String(m.mitreisender_name),
        gepackt: !!m.gepackt,
        gepackt_vorgemerkt: !!m.gepackt_vorgemerkt,
        anzahl: m.anzahl != null ? Number(m.anzahl) : undefined,
        einzelgewicht_override:
          m.einzelgewicht_override != null ? Number(m.einzelgewicht_override) : null,
        transport_id: m.pem_transport_id != null ? String(m.pem_transport_id) : undefined,
        transport_name: m.pem_transport_name != null ? String(m.pem_transport_name) : undefined,
      })
      mitreisendeByEintrag.set(eid, arr)
    }

    const gruppenByEintrag = await loadPackingItemGruppenForVacation(db, mandantId, vacationId, false)

    const items: PackingItem[] = []
    for (const item of rows) {
      const id = String(item.id)
      const mitreisende = mitreisendeByEintrag.get(id) || []

      items.push({
        id,
        packliste_id: String(item.packliste_id),
        gegenstand_id: String(item.gegenstand_id),
        anzahl: Number(item.anzahl),
        gepackt: !!item.gepackt,
        gepackt_vorgemerkt: !!((item as Record<string, unknown>).gepackt_vorgemerkt),
        gepackt_vorgemerkt_durch: (item as Record<string, unknown>).gepackt_vorgemerkt_durch as string | null | undefined,
        bemerkung: item.bemerkung ? String(item.bemerkung) : null,
        transport_id: item.transport_id ? String(item.transport_id) : undefined,
        transport_name: item.transport_name ? String(item.transport_name) : undefined,
        mitreisenden_typ: String(item.mitreisenden_typ || 'pauschal') as 'pauschal' | 'alle' | 'ausgewaehlte',
        mitreisende,
        was: String(item.was),
        kategorie: String(item.kategorie),
        hauptkategorie: String(item.hauptkategorie),
        details: item.details ? String(item.details) : undefined,
        einzelgewicht:
          item.einzelgewicht != null && Number(item.einzelgewicht) > 0
            ? Number(item.einzelgewicht)
            : undefined,
        einzelgewicht_override:
          (item as Record<string, unknown>).einzelgewicht_override != null
            ? Number((item as Record<string, unknown>).einzelgewicht_override)
            : null,
        ausruestung_einzelgewicht:
          (item as Record<string, unknown>).ausruestung_einzelgewicht != null
            ? Number((item as Record<string, unknown>).ausruestung_einzelgewicht)
            : null,
        status: (() => {
          const raw =
            (item as Record<string, unknown>).ausruestung_status ??
            (item as Record<string, unknown>).status ??
            (item as Record<string, unknown>)['ag.status']
          const s = raw != null ? String(raw).trim() : ''
          return s || 'Normal'
        })(),
        ersetzt_durch_id:
          item.ersetzt_durch_id && item.ersetzt_durch_was
            ? String(item.ersetzt_durch_id)
            : null,
        ersetzt_durch_was: item.ersetzt_durch_was ? String(item.ersetzt_durch_was) : null,
        erst_abreisetag_gepackt: !!((item as Record<string, unknown>).erst_abreisetag_gepackt ?? (item as Record<string, unknown>)['ag.erst_abreisetag_gepackt']),
        created_at: String(item.created_at || ''),
        orderHk: item.hk_reihenfolge != null ? Number(item.hk_reihenfolge) : undefined,
        orderK: item.k_reihenfolge != null ? Number(item.k_reihenfolge) : undefined,
        pauschal_gruppen_modus: parsePauschalGruppenModus(
          (item as Record<string, unknown>).pauschal_gruppen_modus
        ),
        verantwortliche_gruppe_id: (item as Record<string, unknown>).verantwortliche_gruppe_id
          ? String((item as Record<string, unknown>).verantwortliche_gruppe_id)
          : null,
        verantwortliche_gruppe_name: (item as Record<string, unknown>).verantwortliche_gruppe_name
          ? String((item as Record<string, unknown>).verantwortliche_gruppe_name)
          : null,
        gruppen: gruppenByEintrag.get(id) ?? [],
      })
    }

    // Temporäre Einträge (nur diese Packliste, nicht in Ausrüstung)
    const packlisteIdResult = await db
      .prepare('SELECT id FROM packlisten WHERE urlaub_id = ? AND mandant_id = ?')
      .bind(vacationId, mandantId)
      .first<{ id: string }>()
    const packlisteId = packlisteIdResult?.id
    if (packlisteId) {
      const pemTempCols = await getD1TableColumnNames(db, 'packlisten_eintrag_mitreisende_temporaer')
      const pemTempAnzahlSelect = pemTempCols.has('anzahl') ? 'pem.anzahl' : 'CAST(NULL AS INTEGER) AS anzahl'
      const pemTempGewichtSelect = pemTempCols.has('einzelgewicht_override')
        ? 'pem.einzelgewicht_override'
        : 'CAST(NULL AS REAL) AS einzelgewicht_override'
      // Mitreisende für temporäre Einträge laden (separate Tabelle)
      const tempMitQuery = `
        SELECT pem.packlisten_eintrag_id, pem.mitreisender_id, m.name as mitreisender_name, pem.gepackt, pem.gepackt_vorgemerkt, ${pemTempAnzahlSelect}, ${pemTempGewichtSelect}, pem.transport_id as pem_transport_id, ${TRANSPORT_NAME_SQL} as pem_transport_name
        FROM packlisten_eintrag_mitreisende_temporaer pem
        JOIN mitreisende m ON pem.mitreisender_id = m.id
        LEFT JOIN transportmittel t ON pem.transport_id = t.id AND t.mandant_id = pem.mandant_id
        WHERE pem.mandant_id = ? AND pem.packlisten_eintrag_id IN (
          SELECT pet.id FROM packlisten_eintraege_temporaer pet
          WHERE pet.packliste_id = ? AND pet.mandant_id = ?
        )
        ORDER BY pem.packlisten_eintrag_id, m.name
      `
      const tempMitResult = await db.prepare(tempMitQuery).bind(mandantId, packlisteId, mandantId).all<{
        packlisten_eintrag_id: string
        mitreisender_id: string
        mitreisender_name: string
        gepackt: number
        gepackt_vorgemerkt?: number
        anzahl?: number | null
        einzelgewicht_override?: number | null
        pem_transport_id?: string | null
        pem_transport_name?: string | null
      }>()
      const tempMitRows = tempMitResult.results || []
      const tempMitreisendeByEintrag = new Map<
        string,
        Array<{
          mitreisender_id: string
          mitreisender_name: string
          gepackt: boolean
          gepackt_vorgemerkt?: boolean
          anzahl?: number
          einzelgewicht_override?: number | null
          transport_id?: string | null
          transport_name?: string
        }>
      >()
      for (const m of tempMitRows) {
        const eid = String(m.packlisten_eintrag_id)
        const arr = tempMitreisendeByEintrag.get(eid) || []
        arr.push({
          mitreisender_id: String(m.mitreisender_id),
          mitreisender_name: String(m.mitreisender_name),
          gepackt: !!m.gepackt,
          gepackt_vorgemerkt: !!m.gepackt_vorgemerkt,
          anzahl: m.anzahl != null ? Number(m.anzahl) : undefined,
          einzelgewicht_override:
            m.einzelgewicht_override != null ? Number(m.einzelgewicht_override) : null,
          transport_id: m.pem_transport_id != null ? String(m.pem_transport_id) : undefined,
          transport_name: m.pem_transport_name != null ? String(m.pem_transport_name) : undefined,
        })
        tempMitreisendeByEintrag.set(eid, arr)
      }

      const tempQuery = `
        SELECT pet.id, pet.packliste_id, pet.was, pet.kategorie_id, pet.anzahl, pet.gepackt, pet.gepackt_vorgemerkt, pet.gepackt_vorgemerkt_durch, pet.bemerkung, pet.transport_id,
               pet.einzelgewicht, pet.pauschal_gruppen_modus, pet.verantwortliche_gruppe_id,
               vg.name AS verantwortliche_gruppe_name,
               k.titel as kategorie, hk.titel as hauptkategorie, hk.reihenfolge as hk_reihenfolge, k.reihenfolge as k_reihenfolge,
               ${TRANSPORT_NAME_SQL} as transport_name, pet.created_at
        FROM packlisten_eintraege_temporaer pet
        JOIN kategorien k ON pet.kategorie_id = k.id
        JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
        LEFT JOIN transportmittel t ON pet.transport_id = t.id AND t.mandant_id = pet.mandant_id
        LEFT JOIN mitreisenden_gruppe vg ON pet.verantwortliche_gruppe_id = vg.id
        WHERE pet.packliste_id = ? AND pet.mandant_id = ?
        ORDER BY hk.reihenfolge, k.reihenfolge, pet.was
      `
      const tempResult = await db.prepare(tempQuery).bind(packlisteId, mandantId).all<Record<string, unknown>>()
      const tempRows = tempResult.results || []
      const tempGruppenByEintrag = await loadPackingItemGruppenForVacation(db, mandantId, vacationId, true)
      for (const row of tempRows) {
        const eid = String(row.id)
        const tempMit = tempMitreisendeByEintrag.get(eid) || []
        items.push({
          id: eid,
          packliste_id: String(row.packliste_id),
          gegenstand_id: '',
          anzahl: Number(row.anzahl),
          gepackt: !!row.gepackt,
          gepackt_vorgemerkt: !!((row as Record<string, unknown>).gepackt_vorgemerkt),
          gepackt_vorgemerkt_durch: (row as Record<string, unknown>).gepackt_vorgemerkt_durch as string | null | undefined,
          bemerkung: row.bemerkung ? String(row.bemerkung) : null,
          transport_id: row.transport_id ? String(row.transport_id) : undefined,
          transport_name: row.transport_name ? String(row.transport_name) : undefined,
          mitreisenden_typ: tempMit.length > 0 ? 'ausgewaehlte' : 'pauschal',
          mitreisende: tempMit,
          was: String(row.was),
          kategorie_id: row.kategorie_id != null ? String(row.kategorie_id) : undefined,
          kategorie: String(row.kategorie),
          hauptkategorie: String(row.hauptkategorie),
          einzelgewicht: row.einzelgewicht != null && Number(row.einzelgewicht) > 0 ? Number(row.einzelgewicht) : undefined,
          created_at: String(row.created_at || ''),
          is_temporaer: true,
          orderHk: row.hk_reihenfolge != null ? Number(row.hk_reihenfolge) : undefined,
          orderK: row.k_reihenfolge != null ? Number(row.k_reihenfolge) : undefined,
          pauschal_gruppen_modus: parsePauschalGruppenModus(
            (row as Record<string, unknown>).pauschal_gruppen_modus
          ),
          verantwortliche_gruppe_id: row.verantwortliche_gruppe_id
            ? String(row.verantwortliche_gruppe_id)
            : null,
          verantwortliche_gruppe_name: row.verantwortliche_gruppe_name
            ? String(row.verantwortliche_gruppe_name)
            : null,
          gruppen: tempGruppenByEintrag.get(eid) ?? [],
        })
      }
    }

    items.sort((a, b) => {
      const hkA = a.orderHk ?? 999
      const hkB = b.orderHk ?? 999
      if (hkA !== hkB) return hkA - hkB
      const kA = a.orderK ?? 999
      const kB = b.orderK ?? 999
      if (kA !== kB) return kA - kB
      return a.was.localeCompare(b.was)
    })

    return items
  } catch (error) {
    console.error('getPackingItems failed for vacationId=', vacationId, error)
    return []
  }
}

/**
 * Hub/Attention: nur Felder für Packfortschritt und Vorgemerkt-Zählung.
 * Ohne Gewichte, Details, Transport-Joins, Sortierung und Schema-PRAGMA.
 */
export async function getPackingItemsForHub(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<PackingItem[]> {
  try {
    const query = `
      SELECT
        pe.id, pe.packliste_id, pe.gegenstand_id, pe.gepackt, pe.gepackt_vorgemerkt,
        pe.pauschal_gruppen_modus,
        CASE WHEN ag.id IS NULL
          THEN '(Gegenstand fehlt in Ausrüstung — Zeile ' || pe.id || ', Ausrüstung ' || pe.gegenstand_id || ')'
          ELSE ag.was END AS was,
        COALESCE(ag.mitreisenden_typ, 'pauschal') AS mitreisenden_typ,
        TRIM(COALESCE(ag.status, 'Normal')) AS ausruestung_status,
        ag.erst_abreisetag_gepackt AS erst_abreisetag_gepackt,
        COALESCE(hk.titel, '—') AS hauptkategorie
      FROM packlisten_eintraege pe
      JOIN packlisten p ON pe.packliste_id = p.id
      LEFT JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
      LEFT JOIN kategorien k ON ag.kategorie_id = k.id
      LEFT JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      WHERE p.urlaub_id = ? AND p.mandant_id = ? AND pe.mandant_id = p.mandant_id
        AND (
          ag.id IS NULL
          OR TRIM(COALESCE(ag.status, 'Normal')) != 'Fest Installiert'
        )
    `
    const result = await db.prepare(query).bind(vacationId, mandantId).all<Record<string, unknown>>()
    const rows = result.results || []

    const mitQuery = `
      SELECT pem.packlisten_eintrag_id, pem.mitreisender_id, m.name as mitreisender_name,
             pem.gepackt, pem.gepackt_vorgemerkt
      FROM packlisten_eintrag_mitreisende pem
      JOIN mitreisende m ON pem.mitreisender_id = m.id
      WHERE pem.mandant_id = ? AND pem.packlisten_eintrag_id IN (
        SELECT pe.id FROM packlisten_eintraege pe
        JOIN packlisten p ON pe.packliste_id = p.id
        WHERE p.urlaub_id = ? AND p.mandant_id = ?
      )
    `
    const mitResult = await db.prepare(mitQuery).bind(mandantId, vacationId, mandantId).all<{
      packlisten_eintrag_id: string
      mitreisender_id: string
      mitreisender_name: string
      gepackt: number
      gepackt_vorgemerkt?: number
    }>()
    const mitreisendeByEintrag = new Map<string, PackingItem['mitreisende']>()
    for (const m of mitResult.results || []) {
      const eid = String(m.packlisten_eintrag_id)
      const arr = mitreisendeByEintrag.get(eid) || []
      arr.push({
        mitreisender_id: String(m.mitreisender_id),
        mitreisender_name: String(m.mitreisender_name),
        gepackt: !!m.gepackt,
        gepackt_vorgemerkt: !!m.gepackt_vorgemerkt,
      })
      mitreisendeByEintrag.set(eid, arr)
    }

    const gruppenByEintrag = await loadPackingItemGruppenForVacation(db, mandantId, vacationId, false)

    const items: PackingItem[] = []
    for (const item of rows) {
      const id = String(item.id)
      items.push({
        id,
        packliste_id: String(item.packliste_id),
        gegenstand_id: String(item.gegenstand_id),
        anzahl: 1,
        gepackt: !!item.gepackt,
        gepackt_vorgemerkt: !!item.gepackt_vorgemerkt,
        mitreisenden_typ: String(item.mitreisenden_typ || 'pauschal') as PackingItem['mitreisenden_typ'],
        mitreisende: mitreisendeByEintrag.get(id) || [],
        was: String(item.was),
        kategorie: '',
        hauptkategorie: String(item.hauptkategorie),
        status: (() => {
          const raw =
            (item as Record<string, unknown>).ausruestung_status ??
            (item as Record<string, unknown>).status
          const s = raw != null ? String(raw).trim() : ''
          return s || 'Normal'
        })(),
        erst_abreisetag_gepackt: !!item.erst_abreisetag_gepackt,
        created_at: '',
        pauschal_gruppen_modus: parsePauschalGruppenModus(item.pauschal_gruppen_modus),
        gruppen: gruppenByEintrag.get(id) ?? [],
      })
    }

    const packlisteIdResult = await db
      .prepare('SELECT id FROM packlisten WHERE urlaub_id = ? AND mandant_id = ?')
      .bind(vacationId, mandantId)
      .first<{ id: string }>()
    const packlisteId = packlisteIdResult?.id
    if (packlisteId) {
      const tempMitQuery = `
        SELECT pem.packlisten_eintrag_id, pem.mitreisender_id, m.name as mitreisender_name,
               pem.gepackt, pem.gepackt_vorgemerkt
        FROM packlisten_eintrag_mitreisende_temporaer pem
        JOIN mitreisende m ON pem.mitreisender_id = m.id
        WHERE pem.mandant_id = ? AND pem.packlisten_eintrag_id IN (
          SELECT pet.id FROM packlisten_eintraege_temporaer pet
          WHERE pet.packliste_id = ? AND pet.mandant_id = ?
        )
      `
      const tempMitResult = await db.prepare(tempMitQuery).bind(mandantId, packlisteId, mandantId).all<{
        packlisten_eintrag_id: string
        mitreisender_id: string
        mitreisender_name: string
        gepackt: number
        gepackt_vorgemerkt?: number
      }>()
      const tempMitreisendeByEintrag = new Map<string, PackingItem['mitreisende']>()
      for (const m of tempMitResult.results || []) {
        const eid = String(m.packlisten_eintrag_id)
        const arr = tempMitreisendeByEintrag.get(eid) || []
        arr.push({
          mitreisender_id: String(m.mitreisender_id),
          mitreisender_name: String(m.mitreisender_name),
          gepackt: !!m.gepackt,
          gepackt_vorgemerkt: !!m.gepackt_vorgemerkt,
        })
        tempMitreisendeByEintrag.set(eid, arr)
      }

      const tempQuery = `
        SELECT pet.id, pet.packliste_id, pet.was, pet.gepackt, pet.gepackt_vorgemerkt,
               pet.pauschal_gruppen_modus, hk.titel as hauptkategorie
        FROM packlisten_eintraege_temporaer pet
        JOIN kategorien k ON pet.kategorie_id = k.id
        JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
        WHERE pet.packliste_id = ? AND pet.mandant_id = ?
      `
      const tempResult = await db.prepare(tempQuery).bind(packlisteId, mandantId).all<Record<string, unknown>>()
      const tempGruppenByEintrag = await loadPackingItemGruppenForVacation(db, mandantId, vacationId, true)
      for (const row of tempResult.results || []) {
        const eid = String(row.id)
        const tempMit = tempMitreisendeByEintrag.get(eid) || []
        items.push({
          id: eid,
          packliste_id: String(row.packliste_id),
          gegenstand_id: '',
          anzahl: 1,
          gepackt: !!row.gepackt,
          gepackt_vorgemerkt: !!row.gepackt_vorgemerkt,
          mitreisenden_typ: tempMit.length > 0 ? 'ausgewaehlte' : 'pauschal',
          mitreisende: tempMit,
          was: String(row.was),
          kategorie: '',
          hauptkategorie: String(row.hauptkategorie),
          created_at: '',
          is_temporaer: true,
          pauschal_gruppen_modus: parsePauschalGruppenModus(row.pauschal_gruppen_modus),
          gruppen: tempGruppenByEintrag.get(eid) ?? [],
        })
      }
    }

    return items
  } catch (error) {
    console.error('getPackingItemsForHub failed for vacationId=', vacationId, error)
    return []
  }
}

/**
 * Packfortschritt eines Urlaubs, in einer Abfrage gezählt. Gleiche Regeln wie `getPackingItemsForHub` +
 * `computePackingProgress` (Gleichstand im Test), aber ohne alle Einträge in den Worker zu laden (CPU, 1102).
 */
export async function getPackstand(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  /** Teile „erst am Abreisetag“ zählen erst dann mit */
  { istAbreisetag }: { istAbreisetag: boolean }
): Promise<{ packed: number; total: number; percent: number }> {
  const gruppenModus = `COALESCE(e.pauschal_gruppen_modus, 'einmal') IN ('pro_gruppe', 'ausgewaehlte_gruppen')`
  const row = await db
    .prepare(
      `WITH liste AS (SELECT id, mandant_id FROM packlisten WHERE urlaub_id = ? AND mandant_id = ?),
       e AS (
         SELECT pe.id, pe.gepackt, pe.pauschal_gruppen_modus,
                COALESCE(NULLIF(ag.mitreisenden_typ, ''), 'pauschal') = 'pauschal' AS pauschal
         FROM packlisten_eintraege pe
         JOIN liste l ON pe.packliste_id = l.id AND pe.mandant_id = l.mandant_id
         LEFT JOIN ausruestungsgegenstaende ag ON ag.id = pe.gegenstand_id
         WHERE TRIM(COALESCE(ag.status, 'Normal')) NOT IN ('Fest Installiert', 'Immer gepackt')
           AND (? = 1 OR COALESCE(ag.erst_abreisetag_gepackt, 0) = 0)
       ),
       t AS (
         SELECT pet.id, pet.gepackt, pet.pauschal_gruppen_modus,
                NOT EXISTS (
                  SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer pem
                  JOIN mitreisende m ON m.id = pem.mitreisender_id
                  WHERE pem.packlisten_eintrag_id = pet.id AND pem.mandant_id = pet.mandant_id
                ) AS pauschal
         FROM packlisten_eintraege_temporaer pet
         JOIN liste l ON pet.packliste_id = l.id AND pet.mandant_id = l.mandant_id
         JOIN kategorien k ON k.id = pet.kategorie_id
         JOIN hauptkategorien hk ON hk.id = k.hauptkategorie_id
       ),
       -- Zwei Zähl-Teile, weil D1 höchstens fünf UNION-Glieder je Abfrage erlaubt
       ze AS (
         SELECT e.gepackt FROM e WHERE e.pauschal AND NOT ${gruppenModus}
         UNION ALL
         SELECT g.gepackt FROM e JOIN packlisten_eintrag_gruppen g ON g.packlisten_eintrag_id = e.id
           JOIN liste l ON g.mandant_id = l.mandant_id JOIN mitreisenden_gruppe mg ON mg.id = g.gruppe_id
           WHERE e.pauschal AND ${gruppenModus}
         UNION ALL
         SELECT pem.gepackt FROM e JOIN packlisten_eintrag_mitreisende pem ON pem.packlisten_eintrag_id = e.id
           JOIN liste l ON pem.mandant_id = l.mandant_id JOIN mitreisende m ON m.id = pem.mitreisender_id
           WHERE NOT e.pauschal
       ),
       zt AS (
         SELECT t.gepackt FROM t WHERE t.pauschal AND NOT ${gruppenModus.replace('e.', 't.')}
         UNION ALL
         SELECT g.gepackt FROM t JOIN packlisten_eintrag_gruppen_temporaer g ON g.packlisten_eintrag_id = t.id
           JOIN liste l ON g.mandant_id = l.mandant_id JOIN mitreisenden_gruppe mg ON mg.id = g.gruppe_id
           WHERE t.pauschal AND ${gruppenModus.replace('e.', 't.')}
         UNION ALL
         SELECT pem.gepackt FROM t JOIN packlisten_eintrag_mitreisende_temporaer pem ON pem.packlisten_eintrag_id = t.id
           JOIN liste l ON pem.mandant_id = l.mandant_id JOIN mitreisende m ON m.id = pem.mitreisender_id
           WHERE NOT t.pauschal
       )
       SELECT a.total + b.total AS total, a.packed + b.packed AS packed
       FROM (SELECT COUNT(*) AS total, COUNT(CASE WHEN gepackt THEN 1 END) AS packed FROM ze) a,
            (SELECT COUNT(*) AS total, COUNT(CASE WHEN gepackt THEN 1 END) AS packed FROM zt) b`
    )
    .bind(vacationId, mandantId, istAbreisetag ? 1 : 0)
    .first<{ total: number; packed: number }>()
  const total = row?.total ?? 0
  const packed = row?.packed ?? 0
  return { packed, total, percent: total > 0 ? Math.round((packed / total) * 100) : 0 }
}

/**
 * Nur Ausrüstungs-IDs der Packliste – für Verbrauch-Relevanz ohne Hub-Volljoin.
 */
export async function getPackingGegenstandIdsForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<string[]> {
  try {
    const res = await db
      .prepare(
        `SELECT DISTINCT pe.gegenstand_id AS gegenstand_id
         FROM packlisten_eintraege pe
         JOIN packlisten p ON pe.packliste_id = p.id
         WHERE p.urlaub_id = ? AND p.mandant_id = ? AND pe.mandant_id = p.mandant_id
           AND pe.gegenstand_id IS NOT NULL
           AND TRIM(pe.gegenstand_id) != ''`
      )
      .bind(vacationId, mandantId)
      .all<{ gegenstand_id: string }>()
    return (res.results || []).map((r) => String(r.gegenstand_id))
  } catch (error) {
    console.error('getPackingGegenstandIdsForVacation failed for vacationId=', vacationId, error)
    return []
  }
}

/**
 * Vorgemerk-Status eines Pauschal-Eintrags (für Kind-Berechtigung: nur eigene Vormerkung entfernen)
 */
export async function getPackingItemPauschalVorgemerkt(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<{ gepackt_vorgemerkt: boolean; gepackt_vorgemerkt_durch: string | null } | null> {
  const row = await db
    .prepare(
      `SELECT gepackt_vorgemerkt, gepackt_vorgemerkt_durch FROM packlisten_eintraege WHERE id = ? AND mandant_id = ?
       UNION ALL
       SELECT gepackt_vorgemerkt, gepackt_vorgemerkt_durch FROM packlisten_eintraege_temporaer WHERE id = ? AND mandant_id = ?
       LIMIT 1`
    )
    .bind(id, mandantId, id, mandantId)
    .first<{ gepackt_vorgemerkt: number; gepackt_vorgemerkt_durch: string | null }>()
  if (!row) return null
  return {
    gepackt_vorgemerkt: !!row.gepackt_vorgemerkt,
    gepackt_vorgemerkt_durch: row.gepackt_vorgemerkt_durch,
  }
}

/**
 * Aktualisieren eines Packartikels
 */
export async function updatePackingItem(
  db: D1Database,
  mandantId: string,
  id: string,
  updates: {
    gepackt?: boolean
    gepackt_vorgemerkt?: boolean
    gepackt_vorgemerkt_durch?: string | null
    anzahl?: number
    bemerkung?: string | null
    transport_id?: string | null
    /** Gegenstand durch Nachfolger ersetzen (normale Packlisten-Einträge). */
    gegenstand_id?: string
    /** Nur für `packlisten_eintraege_temporaer` (Freitext-Bezeichnung). */
    was?: string | null
    /** Nur für temporäre Einträge. */
    kategorie_id?: string | null
  }
): Promise<boolean> {
  try {
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.gepackt !== undefined) {
      fields.push('gepackt = ?')
      values.push(updates.gepackt ? 1 : 0)
    }
    if (updates.gepackt_vorgemerkt !== undefined) {
      fields.push('gepackt_vorgemerkt = ?')
      values.push(updates.gepackt_vorgemerkt ? 1 : 0)
    }
    if (updates.gepackt_vorgemerkt_durch !== undefined) {
      fields.push('gepackt_vorgemerkt_durch = ?')
      values.push(updates.gepackt_vorgemerkt_durch || null)
    }
    if (updates.anzahl !== undefined) {
      fields.push('anzahl = ?')
      values.push(updates.anzahl)
    }
    if (updates.bemerkung !== undefined) {
      fields.push('bemerkung = ?')
      values.push(updates.bemerkung || '')
    }
    if (updates.transport_id !== undefined) {
      fields.push('transport_id = ?')
      values.push(updates.transport_id || null)
    }
    if (updates.gegenstand_id !== undefined) {
      fields.push('gegenstand_id = ?')
      values.push(updates.gegenstand_id)
    }

    if (fields.length > 0) {
      values.push(id, mandantId)
      const query = `UPDATE packlisten_eintraege SET ${fields.join(', ')}, updated_at = datetime('now') WHERE id = ? AND mandant_id = ?`
      const r = await db.prepare(query).bind(...values).run()
      if (r.meta.changes > 0) return true
    }

    // Temporärer Eintrag: gleiche Felder (gepackt, gepackt_vorgemerkt, anzahl, bemerkung, transport_id) plus was
    const tempFields: string[] = []
    const tempValues: (string | number | null)[] = []
    if (updates.gepackt !== undefined) {
      tempFields.push('gepackt = ?')
      tempValues.push(updates.gepackt ? 1 : 0)
    }
    if (updates.gepackt_vorgemerkt !== undefined) {
      tempFields.push('gepackt_vorgemerkt = ?')
      tempValues.push(updates.gepackt_vorgemerkt ? 1 : 0)
    }
    if (updates.gepackt_vorgemerkt_durch !== undefined) {
      tempFields.push('gepackt_vorgemerkt_durch = ?')
      tempValues.push(updates.gepackt_vorgemerkt_durch || null)
    }
    if (updates.anzahl !== undefined) {
      tempFields.push('anzahl = ?')
      tempValues.push(updates.anzahl)
    }
    if (updates.bemerkung !== undefined) {
      tempFields.push('bemerkung = ?')
      tempValues.push(updates.bemerkung || '')
    }
    if (updates.transport_id !== undefined) {
      tempFields.push('transport_id = ?')
      tempValues.push(updates.transport_id || null)
    }
    if (updates.was !== undefined) {
      tempFields.push('was = ?')
      tempValues.push(updates.was?.trim() ?? '')
    }
    if (updates.kategorie_id !== undefined) {
      tempFields.push('kategorie_id = ?')
      tempValues.push(updates.kategorie_id || null)
    }
    if (tempFields.length === 0) return true
    tempValues.push(id, mandantId)
    const tempQuery = `UPDATE packlisten_eintraege_temporaer SET ${tempFields.join(', ')}, updated_at = datetime('now') WHERE id = ? AND mandant_id = ?`
    const rt = await db.prepare(tempQuery).bind(...tempValues).run()
    // Weder normaler noch temporärer Eintrag des Teams
    return (rt.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating packing item:', error)
    return false
  }
}

/**
 * Eintrag in der Mitreisenden-Zuordnung für einen Packlisten-Eintrag.
 * `id` ist immer der Mitreisenden-ID; `anzahl` setzt optional einen
 * abweichenden Pro-Person-Wert (NULL → verwendet Eintrags-Gesamtanzahl).
 */
export type PackingItemMitreisenderInput = string | { id: string; anzahl?: number | null }

/**
 * Hinzufügen eines Gegenstands zur Packliste.
 *
 * Unterstützt Pro-Person-Mengen: Mitreisende können entweder als reine IDs
 * oder als `{ id, anzahl }` übergeben werden. Bei gesetzter `anzahl` wird der
 * Wert in `packlisten_eintrag_mitreisende.anzahl` hinterlegt (Migration 0003).
 */
export async function addPackingItem(
  db: D1Database,
  mandantId: string,
  packlisteId: string,
  gegenstandId: string,
  anzahl: number,
  bemerkung?: string | null,
  transportId?: string | null,
  mitreisende?: PackingItemMitreisenderInput[],
  pauschalGruppenModus: PauschalGruppenModus = 'einmal'
): Promise<string | null> {
  try {
    const resolvedTransportId = await resolvePackTransportForPackliste(
      db,
      mandantId,
      packlisteId,
      transportId
    )
    const id = crypto.randomUUID()
    // Eintrag erbt das Team der Packliste; fremde Packliste oder fremder Gegenstand → nichts angelegt
    const r = await db
      .prepare(
        `INSERT INTO packlisten_eintraege
         (id, packliste_id, gegenstand_id, anzahl, bemerkung, transport_id, pauschal_gruppen_modus, mandant_id)
         SELECT ?, p.id, a.id, ?, ?, ?, ?, p.mandant_id
         FROM packlisten p JOIN ausruestungsgegenstaende a ON a.id = ? AND a.mandant_id = p.mandant_id
         WHERE p.id = ? AND p.mandant_id = ?`
      )
      .bind(id, anzahl, bemerkung || null, resolvedTransportId, pauschalGruppenModus, gegenstandId, packlisteId, mandantId)
      .run()
    if ((r.meta?.changes ?? 0) === 0) return null


    // Add mitreisende associations if provided
    if (mitreisende && mitreisende.length > 0) {
      for (const entry of mitreisende) {
        const mitreisenderId = typeof entry === 'string' ? entry : entry.id
        const personAnzahl = typeof entry === 'string' ? null : (entry.anzahl ?? null)
        await db
          .prepare(
            'INSERT INTO packlisten_eintrag_mitreisende (packlisten_eintrag_id, mitreisender_id, gepackt, anzahl, mandant_id) VALUES (?, ?, ?, ?, ?)'
          )
          .bind(id, mitreisenderId, 0, personAnzahl, mandantId)
          .run()
      }
    }

    return id
  } catch (error) {
    console.error('Error adding packing item:', error)
    return null
  }
}

/**
 * Temporären Packlisteneintrag hinzufügen (nur diese Packliste, nicht in Ausrüstung)
 */
export async function addTemporaryPackingItem(
  db: D1Database,
  mandantId: string,
  packlisteId: string,
  was: string,
  kategorieId: string,
  anzahl: number,
  bemerkung?: string | null,
  transportId?: string | null,
  mitreisende?: string[],
  pauschalGruppenModus: PauschalGruppenModus = 'einmal'
): Promise<string | null> {
  try {
    const resolvedTransportId = await resolvePackTransportForPackliste(
      db,
      mandantId,
      packlisteId,
      transportId
    )
    const id = crypto.randomUUID()
    const modus = mitreisende && mitreisende.length > 0 ? 'einmal' : pauschalGruppenModus
    const r = await db
      .prepare(
        `INSERT INTO packlisten_eintraege_temporaer
         (id, packliste_id, was, kategorie_id, anzahl, bemerkung, transport_id, pauschal_gruppen_modus, mandant_id)
         SELECT ?, p.id, ?, k.id, ?, ?, ?, ?, p.mandant_id
         FROM packlisten p JOIN kategorien k ON k.id = ? AND k.mandant_id = p.mandant_id
         WHERE p.id = ? AND p.mandant_id = ?`
      )
      .bind(id, was.trim(), anzahl, bemerkung || null, resolvedTransportId, modus, kategorieId, packlisteId, mandantId)
      .run()
    if ((r.meta?.changes ?? 0) === 0) return null
    // optionale Mitreisende-Zuordnung für temporäre Einträge
    if (mitreisende && mitreisende.length > 0) {
      for (const mitreisenderId of mitreisende) {
        await db
          .prepare(
            'INSERT INTO packlisten_eintrag_mitreisende_temporaer (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt, mandant_id) VALUES (?, ?, 0, 0, ?)'
          )
          .bind(id, mitreisenderId, mandantId)
          .run()
      }
    }
    return id
  } catch (error) {
    console.error('Error adding temporary packing item:', error)
    return null
  }
}

/**
 * Löschen eines Packartikels (normal oder temporär)
 */
export async function deletePackingItem(db: D1Database, mandantId: string, id: string): Promise<boolean> {
  try {
    const r1 = await db
      .prepare('DELETE FROM packlisten_eintraege WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    if (r1.meta.changes && r1.meta.changes > 0) return true
    const r2 = await db
      .prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    return (r2.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting packing item:', error)
    return false
  }
}

/**
 * Abrufen der Urlaubs-ID zu einem Packlisten-Eintrag (normal oder temporär)
 */
export async function getVacationIdFromPackingItem(
  db: D1Database,
  mandantId: string,
  packingItemId: string
): Promise<string | null> {
  const map = await getVacationIdsFromPackingItems(db, mandantId, [packingItemId])
  return map.get(packingItemId) ?? null
}

const PACKING_ITEM_IN_CHUNK = 80

/**
 * Urlaubs-IDs für viele Packlisten-Einträge in wenigen Queries (normal + temporär).
 * Vermeidet N+1 in Batch-APIs.
 */
export async function getVacationIdsFromPackingItems(
  db: D1Database,
  mandantId: string,
  packingItemIds: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const unique = [...new Set(packingItemIds.filter((id) => typeof id === 'string' && id.length > 0))]
  if (unique.length === 0) return out

  try {
    for (let i = 0; i < unique.length; i += PACKING_ITEM_IN_CHUNK) {
      const chunk = unique.slice(i, i + PACKING_ITEM_IN_CHUNK)
      const ph = chunk.map(() => '?').join(',')
      const [normal, temp] = await Promise.all([
        db
          .prepare(
            `SELECT pe.id AS id, p.urlaub_id AS urlaub_id
             FROM packlisten_eintraege pe
             JOIN packlisten p ON p.id = pe.packliste_id AND p.mandant_id = pe.mandant_id
             WHERE pe.mandant_id = ? AND pe.id IN (${ph})`
          )
          .bind(mandantId, ...chunk)
          .all<{ id: string; urlaub_id: string }>(),
        db
          .prepare(
            `SELECT pet.id AS id, p.urlaub_id AS urlaub_id
             FROM packlisten_eintraege_temporaer pet
             JOIN packlisten p ON p.id = pet.packliste_id AND p.mandant_id = pet.mandant_id
             WHERE pet.mandant_id = ? AND pet.id IN (${ph})`
          )
          .bind(mandantId, ...chunk)
          .all<{ id: string; urlaub_id: string }>(),
      ])
      for (const row of normal.results || []) out.set(String(row.id), String(row.urlaub_id))
      for (const row of temp.results || []) out.set(String(row.id), String(row.urlaub_id))
    }
  } catch (error) {
    console.error('Error fetching vacation ids from packing items:', error)
  }
  return out
}

/** IDs filtern, die zum angegebenen Urlaub gehören. */
export function filterPackingItemIdsForVacation(
  vacationByItemId: Map<string, string>,
  itemIds: string[],
  vacationId: string
): string[] {
  return itemIds.filter((id) => vacationByItemId.get(id) === vacationId)
}

type PackingItemBulkPatch = {
  transport_id?: string | null
  bemerkung?: string | null
  anzahl?: number
}

/**
 * Gleiches Patch auf viele Packlisten-Einträge (normal + temporär) per IN-UPDATE.
 */
export async function updatePackingItemsBatch(
  db: D1Database,
  mandantId: string,
  itemIds: string[],
  updates: PackingItemBulkPatch
): Promise<number> {
  const unique = [...new Set(itemIds)]
  if (unique.length === 0) return 0

  const fields: string[] = []
  const values: (string | number | null)[] = []
  if (updates.transport_id !== undefined) {
    fields.push('transport_id = ?')
    values.push(updates.transport_id || null)
  }
  if (updates.bemerkung !== undefined) {
    fields.push('bemerkung = ?')
    values.push(updates.bemerkung || '')
  }
  if (updates.anzahl !== undefined) {
    fields.push('anzahl = ?')
    values.push(updates.anzahl)
  }
  if (fields.length === 0) return 0

  const setSql = `${fields.join(', ')}, updated_at = datetime('now')`
  let changed = 0
  try {
    for (let i = 0; i < unique.length; i += PACKING_ITEM_IN_CHUNK) {
      const chunk = unique.slice(i, i + PACKING_ITEM_IN_CHUNK)
      const ph = chunk.map(() => '?').join(',')
      const bind = [...values, mandantId, ...chunk]
      const [r1, r2] = await db.batch([
        db
          .prepare(`UPDATE packlisten_eintraege SET ${setSql} WHERE mandant_id = ? AND id IN (${ph})`)
          .bind(...bind),
        db
          .prepare(`UPDATE packlisten_eintraege_temporaer SET ${setSql} WHERE mandant_id = ? AND id IN (${ph})`)
          .bind(...bind),
      ])
      changed += Number(r1?.meta?.changes ?? 0) + Number(r2?.meta?.changes ?? 0)
    }
    return changed
  } catch (error) {
    console.error('Error batch updating packing items:', error)
    return 0
  }
}

/**
 * Viele Packlisten-Einträge löschen (FK CASCADE für Mitreisende/Gruppen).
 */
export async function deletePackingItemsBatch(
  db: D1Database,
  mandantId: string,
  itemIds: string[]
): Promise<number> {
  const unique = [...new Set(itemIds)]
  if (unique.length === 0) return 0
  let deleted = 0
  try {
    for (let i = 0; i < unique.length; i += PACKING_ITEM_IN_CHUNK) {
      const chunk = unique.slice(i, i + PACKING_ITEM_IN_CHUNK)
      const ph = chunk.map(() => '?').join(',')
      const [r1, r2] = await db.batch([
        db
          .prepare(`DELETE FROM packlisten_eintraege WHERE mandant_id = ? AND id IN (${ph})`)
          .bind(mandantId, ...chunk),
        db
          .prepare(`DELETE FROM packlisten_eintraege_temporaer WHERE mandant_id = ? AND id IN (${ph})`)
          .bind(mandantId, ...chunk),
      ])
      deleted += Number(r1?.meta?.changes ?? 0) + Number(r2?.meta?.changes ?? 0)
    }
    return deleted
  } catch (error) {
    console.error('Error batch deleting packing items:', error)
    return 0
  }
}

export type AddPackingItemBatchInput = {
  gegenstandId: string
  anzahl?: number
  bemerkung?: string | null
  transportId?: string | null
  mitreisende?: PackingItemMitreisenderInput[]
  pauschalGruppenModus?: PauschalGruppenModus
}

/**
 * Mehrere Packlisten-Einträge inkl. Mitreisende in D1-Batches einfügen.
 */
export async function addPackingItemsBatch(
  db: D1Database,
  mandantId: string,
  packlisteId: string,
  items: AddPackingItemBatchInput[]
): Promise<{ success: boolean; gegenstandId?: string; id?: string | null }[]> {
  const results: { success: boolean; gegenstandId?: string; id?: string | null }[] = []
  const statements: D1PreparedStatement[] = []
  const pending: {
    resultIndex: number
    itemIndex: number
    id: string
    gegenstandId: string
  }[] = []

  // Packliste muss zum Team gehören; danach tragen alle neuen Zeilen dieses Team
  const vacationRow = await db
    .prepare('SELECT urlaub_id FROM packlisten WHERE id = ? AND mandant_id = ?')
    .bind(packlisteId, mandantId)
    .first<{ urlaub_id: string }>()
  if (!vacationRow) return items.map((item) => ({ success: false, gegenstandId: item.gegenstandId }))
  // Nur Gegenstände des Teams
  const gegenstaendeRes = await db
    .prepare(
      'SELECT id FROM ausruestungsgegenstaende WHERE mandant_id = ? AND id IN (SELECT value FROM json_each(?))'
    )
    .bind(mandantId, JSON.stringify([...new Set(items.map((i) => i.gegenstandId).filter(Boolean))]))
    .all<{ id: string }>()
  const gegenstaendeImTeam = new Set((gegenstaendeRes.results ?? []).map((r) => r.id))
  const vacationIds = await getVacationTransportIds(db, mandantId, vacationRow.urlaub_id)
  const vehicles = vacationIds.length > 0 ? await getTransportVehicles(db, mandantId) : []


  items.forEach((item, itemIndex) => {
    if (!item.gegenstandId || !gegenstaendeImTeam.has(item.gegenstandId)) {
      results.push({ success: false, gegenstandId: item.gegenstandId || undefined })
      return
    }
    const id = crypto.randomUUID()
    const anzahl = item.anzahl ?? 1
    const mitreisende = item.mitreisende ?? []
    const modus = item.pauschalGruppenModus ?? 'einmal'
    const resolvedTransportId =
      vacationIds.length > 0
        ? resolveVacationPackTransportId(item.transportId, vacationIds, vehicles)
        : item.transportId || null

    const resultIndex = results.length
    results.push({ success: false, gegenstandId: item.gegenstandId, id })
    pending.push({ resultIndex, itemIndex, id, gegenstandId: item.gegenstandId })

    statements.push(
      db
        .prepare(
          'INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, bemerkung, transport_id, pauschal_gruppen_modus, mandant_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(
          id,
          packlisteId,
          item.gegenstandId,
          anzahl,
          item.bemerkung || null,
          resolvedTransportId,
          modus,
          mandantId
        )
    )

    for (const entry of mitreisende) {
      const mitreisenderId = typeof entry === 'string' ? entry : entry.id
      const personAnzahl = typeof entry === 'string' ? null : (entry.anzahl ?? null)
      statements.push(
        db
          .prepare(
            'INSERT INTO packlisten_eintrag_mitreisende (packlisten_eintrag_id, mitreisender_id, gepackt, anzahl, mandant_id) VALUES (?, ?, ?, ?, ?)'
          )
          .bind(id, mitreisenderId, 0, personAnzahl, mandantId)
      )
    }
  })

  if (statements.length === 0) return results

  try {
    const BATCH_CHUNK = 40
    for (let i = 0; i < statements.length; i += BATCH_CHUNK) {
      await db.batch(statements.slice(i, i + BATCH_CHUNK))
    }
    for (const p of pending) {
      results[p.resultIndex] = {
        success: true,
        gegenstandId: p.gegenstandId,
        id: p.id,
      }
    }
  } catch (error) {
    console.error('Error batch adding packing items:', error)
    for (const p of pending) {
      const src = items[p.itemIndex]
      if (!src) continue
      const id = await addPackingItem(
        db,
        mandantId,
        packlisteId,
        src.gegenstandId,
        src.anzahl ?? 1,
        src.bemerkung,
        src.transportId ?? null,
        src.mitreisende ?? [],
        src.pauschalGruppenModus ?? 'einmal'
      )
      results[p.resultIndex] = {
        success: !!id,
        gegenstandId: p.gegenstandId,
        id,
      }
    }
  }
  return results
}

/**
 * Abrufen der Packliste-ID für einen Urlaub
 */
export async function getPacklisteId(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<string | null> {
  try {
    const result = await db
      .prepare('SELECT id FROM packlisten WHERE urlaub_id = ? AND mandant_id = ?')
      .bind(vacationId, mandantId)
      .first<{ id: string }>()
    return result?.id || null
  } catch (error) {
    console.error('Error fetching packliste ID:', error)
    return null
  }
}
