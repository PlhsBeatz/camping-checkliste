/**
 * Transportmittel, Festgewichte und Wohnwagen-Katalog
 *
 * Mandantenfähig (#403): Funktionen bekommen das aktive Team (`mandantId`) und filtern Fahrzeuge,
 * Urlaubs-Fahrzeuge und manuelle Festgewichte danach. Fremde IDs verhalten sich wie unbekannte.
 * Der Wohnwagen-Katalog ist plattformweit (ohne Team).
 */

import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { todayInAppTimezone } from '../app-timezone'
import { filterVehiclesByGruppeIds } from '../pauschal-gruppen'
import {
  dayBeforeYmd,
  defaultTransportIdsForDate,
  type Fahrzeugtyp,
  iconKeyFromFahrzeugtyp,
  inferFahrzeugtypFromIconOrName,
  isAnbau,
  isFahrzeugtyp,
  isTransportActiveOn,
  resolveVacationPackTransportId,
  supportsGrundriss,
  vacationActivityDate,
  zulGesamtgewichtForAnbau,
} from '../transport-types'
import {
  getMitreisendeForVacation,
  getMitreisendenGruppen,
  resolveDefaultGruppeId,
} from './mitreisende'
import { getPacklisteId } from './packing'
import { TRANSPORT_NAME_SQL } from './transport-name'
import type {
  TransportVehicle,
  TransportVehicleFestgewichtManuell,
  TransportVehicleInput,
  WohnwagenKatalogEntry,
} from './types'

/**
 * Abrufen aller Transportmittel
 */
interface TransportVehicleRow {
  id: string
  /** technischer Wert, siehe transport-name.ts */
  name: string
  anzeigename?: string | null
  icon?: string | null
  zul_gesamtgewicht: number
  eigengewicht: number
  fest_installiert_mitrechnen?: number
  fahrzeugtyp?: string | null
  hersteller?: string | null
  modell?: string | null
  max_stuetzlast?: number | null
  max_traglast?: number | null
  aktiv_von?: string | null
  aktiv_bis?: string | null
  ersetzt_durch_id?: string | null
  traeger_transport_id?: string | null
  gruppe_id?: string | null
  gruppe_name?: string | null
  urlaub_standard?: number | boolean | null
  baujahr?: number | null
  laenge_m?: number | null
  breite_m?: number | null
  laenge_gesamt_m?: number | null
  laenge_aufbau_m?: number | null
  deichsel_im_bild?: number | null
  mass_hinweis?: string | null
  grundriss_json?: string | null
  grundriss_bild_r2_key?: string | null
  grundriss_bild_content_type?: string | null
  created_at: string
}

function normalizeOptionalPositiveMeters(value: number | null | undefined): number | null {
  if (value == null || value === ('' as unknown as number)) return null
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0 || n > 15) return null
  return Math.round(n * 1000) / 1000
}

function normalizeOptionalBaujahr(value: number | null | undefined): number | null {
  if (value == null) return null
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n < 1950 || n > 2100) return null
  return n
}

function normalizeOptionalGrundrissJson(value: string | null | undefined): string | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length < 3) return null
    for (const pt of parsed) {
      if (!Array.isArray(pt) || pt.length < 2) return null
      if (!Number.isFinite(Number(pt[0])) || !Number.isFinite(Number(pt[1]))) return null
    }
    return JSON.stringify(parsed)
  } catch {
    return null
  }
}

function mapTransportVehicleRow(row: TransportVehicleRow): TransportVehicle {
  const name = row.anzeigename ?? row.name
  const fahrzeugtyp =
    row.fahrzeugtyp && isFahrzeugtyp(row.fahrzeugtyp)
      ? row.fahrzeugtyp
      : inferFahrzeugtypFromIconOrName(row.icon, name)
  return {
    id: row.id,
    name,
    icon: row.icon ?? null,
    zul_gesamtgewicht: row.zul_gesamtgewicht,
    eigengewicht: row.eigengewicht,
    fest_installiert_mitrechnen: !!(row.fest_installiert_mitrechnen ?? 0),
    fahrzeugtyp,
    hersteller: row.hersteller ?? null,
    modell: row.modell ?? null,
    max_stuetzlast: row.max_stuetzlast != null ? Number(row.max_stuetzlast) : null,
    max_traglast: row.max_traglast != null ? Number(row.max_traglast) : null,
    aktiv_von: row.aktiv_von ?? null,
    aktiv_bis: row.aktiv_bis ?? null,
    ersetzt_durch_id: row.ersetzt_durch_id ?? null,
    traeger_transport_id: row.traeger_transport_id ?? null,
    gruppe_id: row.gruppe_id ?? null,
    gruppe_name: row.gruppe_name ?? null,
    urlaub_standard: !!(row.urlaub_standard ?? 0),
    baujahr: row.baujahr != null ? Number(row.baujahr) : null,
    laenge_m: row.laenge_m != null ? Number(row.laenge_m) : null,
    breite_m: row.breite_m != null ? Number(row.breite_m) : null,
    laenge_gesamt_m: row.laenge_gesamt_m != null ? Number(row.laenge_gesamt_m) : null,
    laenge_aufbau_m: row.laenge_aufbau_m != null ? Number(row.laenge_aufbau_m) : null,
    deichsel_im_bild: row.deichsel_im_bild != null ? Number(row.deichsel_im_bild) : null,
    mass_hinweis: row.mass_hinweis != null ? String(row.mass_hinweis) : null,
    grundriss_json: row.grundriss_json ?? null,
    grundriss_bild_r2_key: row.grundriss_bild_r2_key ?? null,
    grundriss_bild_content_type: row.grundriss_bild_content_type ?? null,
    created_at: row.created_at,
  }
}

function normalizeTransportInput(input: TransportVehicleInput): {
  name: string
  icon: string | null
  zulGesamtgewicht: number
  eigengewicht: number
  festInstalliertMitrechnen: boolean
  fahrzeugtyp: Fahrzeugtyp
  hersteller: string | null
  modell: string | null
  maxStuetzlast: number | null
  maxTraglast: number | null
  aktivVon: string | null
  aktivBis: string | null
  ersetztDurchId: string | null
  traegerTransportId: string | null
  gruppeId: string | null
  urlaubStandard: boolean
  baujahr: number | null
  laengeM: number | null
  breiteM: number | null
  grundrissJson: string | null
} {
  const name = input.name.trim()
  const fahrzeugtyp: Fahrzeugtyp = isFahrzeugtyp(input.fahrzeugtyp)
    ? input.fahrzeugtyp
    : inferFahrzeugtypFromIconOrName(input.icon, name)
  const eigengewicht = Number(input.eigengewicht)
  let zulGesamtgewicht = Number(input.zulGesamtgewicht)
  let maxTraglast =
    input.maxTraglast != null && Number.isFinite(input.maxTraglast) ? Number(input.maxTraglast) : null
  if (isAnbau(fahrzeugtyp)) {
    if (maxTraglast == null || maxTraglast <= 0) {
      maxTraglast = Math.max(zulGesamtgewicht - eigengewicht, 0.01)
    }
    zulGesamtgewicht = zulGesamtgewichtForAnbau(eigengewicht, maxTraglast)
  }
  const icon =
    input.icon?.trim() ||
    iconKeyFromFahrzeugtyp(fahrzeugtyp)
  const traegerTransportId = isAnbau(fahrzeugtyp)
    ? input.traegerTransportId?.trim() || null
    : null
  const gruppeId = input.gruppeId?.trim() || null
  const withGrundriss = supportsGrundriss(fahrzeugtyp)
  return {
    name,
    icon,
    zulGesamtgewicht,
    eigengewicht,
    festInstalliertMitrechnen: !!input.festInstalliertMitrechnen,
    fahrzeugtyp,
    hersteller: input.hersteller?.trim() || null,
    modell: input.modell?.trim() || null,
    maxStuetzlast:
      input.maxStuetzlast != null && Number.isFinite(input.maxStuetzlast) && input.maxStuetzlast > 0
        ? Number(input.maxStuetzlast)
        : null,
    maxTraglast: isAnbau(fahrzeugtyp) ? maxTraglast : null,
    aktivVon: input.aktivVon?.trim().slice(0, 10) || null,
    aktivBis: input.aktivBis?.trim().slice(0, 10) || null,
    ersetztDurchId: input.ersetztDurchId?.trim() || null,
    traegerTransportId,
    gruppeId,
    urlaubStandard: !!input.urlaubStandard,
    baujahr: withGrundriss ? normalizeOptionalBaujahr(input.baujahr) : null,
    laengeM: withGrundriss ? normalizeOptionalPositiveMeters(input.laengeM) : null,
    breiteM: withGrundriss ? normalizeOptionalPositiveMeters(input.breiteM) : null,
    grundrissJson: withGrundriss ? normalizeOptionalGrundrissJson(input.grundrissJson) : null,
  }
}

export async function getTransportVehicles(
  db: D1Database,
  mandantId: string
): Promise<TransportVehicle[]> {
  try {
    const result = await db
      .prepare(
        `SELECT t.*, g.name AS gruppe_name
         FROM transportmittel t
         LEFT JOIN mitreisenden_gruppe g ON g.id = t.gruppe_id AND g.mandant_id = t.mandant_id
         WHERE t.mandant_id = ?
         ORDER BY ${TRANSPORT_NAME_SQL}`
      )
      .bind(mandantId)
      .all<TransportVehicleRow>()
    return (result.results || []).map(mapTransportVehicleRow)
  } catch (error) {
    console.error('Error fetching transport vehicles:', error)
    return []
  }
}

export async function getTransportVehicleById(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<TransportVehicle | null> {
  try {
    const row = await db
      .prepare(
        `SELECT t.*, g.name AS gruppe_name
         FROM transportmittel t
         LEFT JOIN mitreisenden_gruppe g ON g.id = t.gruppe_id AND g.mandant_id = t.mandant_id
         WHERE t.id = ? AND t.mandant_id = ?`
      )
      .bind(id, mandantId)
      .first<TransportVehicleRow>()
    return row ? mapTransportVehicleRow(row) : null
  } catch (error) {
    console.error('Error fetching transport vehicle:', error)
    return null
  }
}

/** Trägt schon ein anderes Fahrzeug des Teams diesen Namen? (Namen sind je Team eindeutig) */
export async function transportNameVergeben(
  db: D1Database,
  mandantId: string,
  name: string,
  ausserId?: string
): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 AS ok FROM transportmittel t WHERE t.mandant_id = ? AND ${TRANSPORT_NAME_SQL} = ? AND t.id <> ?`)
    .bind(mandantId, name, ausserId ?? '')
    .first<{ ok: number }>()
  return row != null
}

/**
 * Erstellen eines neuen Transportmittels
 */
export async function createTransportVehicle(
  db: D1Database,
  mandantId: string,
  nameOrInput: string | TransportVehicleInput,
  zulGesamtgewicht?: number,
  eigengewicht?: number,
  festInstalliertMitrechnen: boolean = false,
  icon?: string | null
): Promise<string | null> {
  const input: TransportVehicleInput =
    typeof nameOrInput === 'string'
      ? {
          name: nameOrInput,
          zulGesamtgewicht: zulGesamtgewicht ?? 0,
          eigengewicht: eigengewicht ?? 0,
          festInstalliertMitrechnen,
          icon,
        }
      : nameOrInput
  const n = normalizeTransportInput(input)
  const id = crypto.randomUUID()
  try {
    // gruppeId bereits vom Caller geprüft → direkt nutzen; sonst Default-Haushalt des Teams
    const gruppeId = n.gruppeId || (await resolveDefaultGruppeId(db, mandantId, true))
    try {
      await db
        .prepare(
          `INSERT INTO transportmittel (
            id, mandant_id, name, anzeigename, icon, zul_gesamtgewicht, eigengewicht, fest_installiert_mitrechnen,
            fahrzeugtyp, hersteller, modell, max_stuetzlast, max_traglast,
            aktiv_von, aktiv_bis, ersetzt_durch_id, traeger_transport_id, gruppe_id, urlaub_standard,
            baujahr, laenge_m, breite_m, grundriss_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          mandantId,
          id, // technischer Wert, siehe transport-name.ts
          n.name,
          n.icon,
          n.zulGesamtgewicht,
          n.eigengewicht,
          n.festInstalliertMitrechnen ? 1 : 0,
          n.fahrzeugtyp,
          n.hersteller,
          n.modell,
          n.maxStuetzlast,
          n.maxTraglast,
          n.aktivVon,
          n.aktivBis,
          n.ersetztDurchId,
          n.traegerTransportId,
          gruppeId,
          n.urlaubStandard ? 1 : 0,
          n.baujahr,
          n.laengeM,
          n.breiteM,
          n.grundrissJson
        )
        .run()
      return id
    } catch (error) {
      // Fallback ohne Maße-Spalten (Migration 0068 noch nicht angewendet)
      try {
        await db
          .prepare(
            `INSERT INTO transportmittel (
              id, mandant_id, name, anzeigename, icon, zul_gesamtgewicht, eigengewicht, fest_installiert_mitrechnen,
              fahrzeugtyp, hersteller, modell, max_stuetzlast, max_traglast,
              aktiv_von, aktiv_bis, ersetzt_durch_id, traeger_transport_id, gruppe_id, urlaub_standard
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            id,
            mandantId,
            id, // technischer Wert, siehe transport-name.ts
            n.name,
            n.icon,
            n.zulGesamtgewicht,
            n.eigengewicht,
            n.festInstalliertMitrechnen ? 1 : 0,
            n.fahrzeugtyp,
            n.hersteller,
            n.modell,
            n.maxStuetzlast,
            n.maxTraglast,
            n.aktivVon,
            n.aktivBis,
            n.ersetztDurchId,
            n.traegerTransportId,
            gruppeId,
            n.urlaubStandard ? 1 : 0
          )
          .run()
        return id
      } catch (fallbackError) {
        console.error('Error creating transport vehicle:', fallbackError || error)
        return null
      }
    }
  } catch (error) {
    console.error('Error creating transport vehicle:', error)
    return null
  }
}

/**
 * Aktualisieren eines Transportmittels
 */
export async function updateTransportVehicle(
  db: D1Database,
  mandantId: string,
  id: string,
  nameOrInput: string | TransportVehicleInput,
  zulGesamtgewicht?: number,
  eigengewicht?: number,
  festInstalliertMitrechnen?: boolean,
  icon?: string | null
): Promise<boolean> {
  const input: TransportVehicleInput =
    typeof nameOrInput === 'string'
      ? {
          name: nameOrInput,
          zulGesamtgewicht: zulGesamtgewicht ?? 0,
          eigengewicht: eigengewicht ?? 0,
          festInstalliertMitrechnen,
          icon,
        }
      : nameOrInput
  const n = normalizeTransportInput(input)
  try {
    const gruppeId = n.gruppeId || (await resolveDefaultGruppeId(db, mandantId, true))
    try {
      const r = await db
        .prepare(
          `UPDATE transportmittel SET
            anzeigename = ?, icon = ?, zul_gesamtgewicht = ?, eigengewicht = ?, fest_installiert_mitrechnen = ?,
            fahrzeugtyp = ?, hersteller = ?, modell = ?, max_stuetzlast = ?, max_traglast = ?,
            aktiv_von = ?, aktiv_bis = ?, ersetzt_durch_id = ?, traeger_transport_id = ?, gruppe_id = ?,
            urlaub_standard = ?, baujahr = ?, laenge_m = ?, breite_m = ?, grundriss_json = ?
          WHERE id = ? AND mandant_id = ?`
        )
        .bind(
          n.name,
          n.icon,
          n.zulGesamtgewicht,
          n.eigengewicht,
          n.festInstalliertMitrechnen ? 1 : 0,
          n.fahrzeugtyp,
          n.hersteller,
          n.modell,
          n.maxStuetzlast,
          n.maxTraglast,
          n.aktivVon,
          n.aktivBis,
          n.ersetztDurchId,
          n.traegerTransportId,
          gruppeId,
          n.urlaubStandard ? 1 : 0,
          n.baujahr,
          n.laengeM,
          n.breiteM,
          n.grundrissJson,
          id,
          mandantId
        )
        .run()
      return (r.meta?.changes ?? 0) > 0
    } catch {
      const r = await db
        .prepare(
          `UPDATE transportmittel SET
            anzeigename = ?, icon = ?, zul_gesamtgewicht = ?, eigengewicht = ?, fest_installiert_mitrechnen = ?,
            fahrzeugtyp = ?, hersteller = ?, modell = ?, max_stuetzlast = ?, max_traglast = ?,
            aktiv_von = ?, aktiv_bis = ?, ersetzt_durch_id = ?, traeger_transport_id = ?, gruppe_id = ?,
            urlaub_standard = ?
          WHERE id = ? AND mandant_id = ?`
        )
        .bind(
          n.name,
          n.icon,
          n.zulGesamtgewicht,
          n.eigengewicht,
          n.festInstalliertMitrechnen ? 1 : 0,
          n.fahrzeugtyp,
          n.hersteller,
          n.modell,
          n.maxStuetzlast,
          n.maxTraglast,
          n.aktivVon,
          n.aktivBis,
          n.ersetztDurchId,
          n.traegerTransportId,
          gruppeId,
          n.urlaubStandard ? 1 : 0,
          id,
          mandantId
        )
        .run()
      return (r.meta?.changes ?? 0) > 0
    }
  } catch (error) {
    console.error('Error updating transport vehicle:', error)
    return false
  }
}

/**
 * Löschen eines Transportmittels
 */
/**
 * Prüft, ob alle angegebenen Fahrzeug-IDs (Träger, Nachfolger …) zum Team gehören.
 * Leere Werte zählen nicht. Eine Abfrage.
 */
export async function transportVerweiseImTeam(
  db: D1Database,
  mandantId: string,
  ids: (string | null | undefined)[]
): Promise<boolean> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))]
  if (unique.length === 0) return true
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM transportmittel WHERE mandant_id = ? AND id IN (${unique.map(() => '?').join(',')})`
    )
    .bind(mandantId, ...unique)
    .first<{ n: number }>()
  return (row?.n ?? 0) === unique.length
}

/** false = unbekannt oder anderes Team; DB-Fehler gehen an withAuth (500) */
export async function deleteTransportVehicle(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<boolean> {
  const r = await db
    .prepare('DELETE FROM transportmittel WHERE id = ? AND mandant_id = ?')
    .bind(id, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

/**
 * Ob ein Transportmittel bereits referenziert wird (Ausrüstung, Packlisten, Urlaube, …).
 * Entscheidet den Vorschlagswert Inaktivieren vs. Löschen.
 */
export async function isTransportVehicleInUse(
  db: D1Database,
  mandantId: string,
  transportId: string
): Promise<boolean> {
  try {
    // Nur Fahrzeuge des Teams; Verweise aus umgestellten Tabellen zählen nur im selben Team
    const row = await db
      .prepare(
        `SELECT 1 AS ok FROM transportmittel tm WHERE tm.id = ? AND tm.mandant_id = ? AND (EXISTS (
           SELECT 1 FROM ausruestungsgegenstaende WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM packlisten_eintraege WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM packlisten_eintraege_temporaer WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM packlisten_eintrag_mitreisende WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM urlaub_transportmittel ut WHERE ut.transport_id = ? AND ut.mandant_id = tm.mandant_id
         ) OR EXISTS (
           SELECT 1 FROM urlaub_mitreisende um WHERE um.transport_id = ? AND um.mandant_id = tm.mandant_id
         ) OR EXISTS (
           SELECT 1 FROM faelligkeiten f WHERE f.transport_id = ? AND f.mandant_id = tm.mandant_id
         ) OR EXISTS (
           SELECT 1 FROM verbrauch_messungen v WHERE v.transport_id = ? AND v.mandant_id = tm.mandant_id
         ) OR EXISTS (
           SELECT 1 FROM transportmittel_festgewicht_manuell fm
           WHERE fm.transport_id = ? AND fm.mandant_id = tm.mandant_id
         ) OR EXISTS (
           SELECT 1 FROM hauptkategorien WHERE pauschal_transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM kategorien WHERE pauschal_transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM transportmittel t2
           WHERE t2.mandant_id = tm.mandant_id AND (t2.traeger_transport_id = ? OR t2.ersetzt_durch_id = ?)
         ))`
      )
      .bind(
        transportId,
        mandantId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId
      )
      .first<{ ok: number }>()
    return row != null
  } catch (error) {
    console.error('Error checking transport vehicle usage:', error)
    return true
  }
}

/**
 * Ohne Ersatz inaktivieren: aktiv_bis = gestern (ab heute nicht mehr aktiv).
 */
export async function inactivateTransportVehicle(
  db: D1Database,
  mandantId: string,
  id: string,
  asOfDateYmd?: string
): Promise<boolean> {
  try {
    const asOf = (asOfDateYmd ?? todayInAppTimezone()).trim().slice(0, 10)
    if (!asOf) return false
    const bis = dayBeforeYmd(asOf)
    const result = await db
      .prepare('UPDATE transportmittel SET aktiv_bis = ? WHERE id = ? AND mandant_id = ?')
      .bind(bis, id, mandantId)
      .run()
    return (result.meta.changes ?? 0) > 0
  } catch (error) {
    console.error('Error inactivating transport vehicle:', error)
    return false
  }
}

/** Ob das Fahrzeug am heutigen App-Kalendertag aktiv ist. */
export function isTransportVehicleActiveNow(vehicle: {
  aktiv_von?: string | null
  aktiv_bis?: string | null
}): boolean {
  return isTransportActiveOn(vehicle, todayInAppTimezone())
}

/** Transportmittel-IDs eines Urlaubs (Batch). */
export async function getVacationTransportIds(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<string[]> {
  try {
    const result = await db
      .prepare('SELECT transport_id FROM urlaub_transportmittel WHERE urlaub_id = ? AND mandant_id = ?')
      .bind(vacationId, mandantId)
      .all<{ transport_id: string }>()
    return (result.results || []).map((r) => r.transport_id)
  } catch (error) {
    console.error('Error fetching vacation transport ids:', error)
    return []
  }
}

export async function getVacationTransports(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<TransportVehicle[]> {
  try {
    const result = await db
      .prepare(
        `SELECT t.*, g.name AS gruppe_name
         FROM transportmittel t
         INNER JOIN urlaub_transportmittel ut ON ut.transport_id = t.id AND ut.mandant_id = t.mandant_id
         LEFT JOIN mitreisenden_gruppe g ON g.id = t.gruppe_id AND g.mandant_id = t.mandant_id
         WHERE ut.urlaub_id = ? AND t.mandant_id = ?
         ORDER BY ${TRANSPORT_NAME_SQL}`
      )
      .bind(vacationId, mandantId)
      .all<TransportVehicleRow>()
    return (result.results || []).map(mapTransportVehicleRow)
  } catch (error) {
    console.error('Error fetching vacation transports:', error)
    return []
  }
}

/** Haushalt-IDs für Urlaubs-Transportfilter (Mitreisende oder Standard-Haushalte). */
export async function getTransportGruppeIdsForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<string[]> {
  const people = await getMitreisendeForVacation(db, mandantId, vacationId)
  const fromPeople = [
    ...new Set(people.map((m) => m.gruppe_id).filter((id): id is string => Boolean(id))),
  ]
  if (fromPeople.length > 0) return fromPeople

  const groups = await getMitreisendenGruppen(db, mandantId)
  const standard = groups.filter((g) => g.urlaub_standard_mitnehmen).map((g) => g.id)
  if (standard.length > 0) return standard
  return groups.length > 0 && groups[0] ? [groups[0].id] : []
}

function sameTransportIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every((id) => set.has(id))
}

/** Entfernt Urlaubs-Fahrzeuge, deren Haushalt nicht mehr geplant ist. */
export async function pruneVacationTransportsToGruppen(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  gruppeIds: string[]
): Promise<void> {
  try {
    if (gruppeIds.length === 0) {
      const current = await getVacationTransportIds(db, mandantId, vacationId)
      if (current.length === 0) return
      await setVacationTransports(db, mandantId, vacationId, [])
      return
    }

    const placeholders = gruppeIds.map(() => '?').join(',')
    const result = await db
      .prepare(
        `DELETE FROM urlaub_transportmittel
         WHERE urlaub_id = ? AND mandant_id = ?
           AND transport_id IN (
             SELECT t.id FROM transportmittel t
             WHERE t.mandant_id = ? AND (t.gruppe_id IS NULL OR t.gruppe_id NOT IN (${placeholders}))
           )`
      )
      .bind(vacationId, mandantId, mandantId, ...gruppeIds)
      .run()

    const changes = Number(result.meta?.changes ?? 0)
    if (changes > 0) {
      const kept = await getVacationTransportIds(db, mandantId, vacationId)
      await remapPackingTransportsForVacation(db, mandantId, vacationId, kept)
    }
  } catch (error) {
    console.error('Error pruning vacation transports:', error)
  }
}

/**
 * Fahrzeuge eines Urlaubs setzen. Nur Urlaub und Fahrzeuge des Teams: Zeilen entstehen per
 * INSERT … SELECT aus Urlaub und Fahrzeug im selben Team, fremde IDs werden übergangen.
 */
export async function setVacationTransports(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  transportIds: string[]
): Promise<boolean> {
  try {
    const unique = [...new Set(transportIds.filter(Boolean))]
    const current = await getVacationTransportIds(db, mandantId, vacationId)
    if (sameTransportIdSet(current, unique)) {
      return true
    }

    await db.batch([
      db
        .prepare('DELETE FROM urlaub_transportmittel WHERE urlaub_id = ? AND mandant_id = ?')
        .bind(vacationId, mandantId),
      ...unique.map((tid) =>
        db
          .prepare(
            `INSERT INTO urlaub_transportmittel (urlaub_id, transport_id, mandant_id)
             SELECT u.id, t.id, u.mandant_id
             FROM urlaube u
             JOIN transportmittel t ON t.id = ? AND t.mandant_id = u.mandant_id
             WHERE u.id = ? AND u.mandant_id = ?`
          )
          .bind(tid, vacationId, mandantId)
      ),
    ])
    const gespeichert = await getVacationTransportIds(db, mandantId, vacationId)
    await remapPackingTransportsForVacation(db, mandantId, vacationId, gespeichert)
    return true
  } catch (error) {
    console.error('Error setting vacation transports:', error)
    return false
  }
}

/**
 * Packlisten-Transport aus Stammdaten-ID auf die Urlaubsauswahl abbilden.
 * Ohne Urlaubsauswahl bleibt die Quell-ID unverändert.
 */
export async function resolvePackTransportForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  sourceTransportId: string | null | undefined
): Promise<string | null> {
  if (sourceTransportId == null || sourceTransportId === '') return null
  const vacationIds = await getVacationTransportIds(db, mandantId, vacationId)
  if (vacationIds.length === 0) return sourceTransportId
  const vehicles = await getTransportVehicles(db, mandantId)
  return resolveVacationPackTransportId(sourceTransportId, vacationIds, vehicles)
}

export async function resolvePackTransportForPackliste(
  db: D1Database,
  mandantId: string,
  packlisteId: string,
  sourceTransportId: string | null | undefined
): Promise<string | null> {
  if (sourceTransportId == null || sourceTransportId === '') return null
  const row = await db
    .prepare('SELECT urlaub_id FROM packlisten WHERE id = ? AND mandant_id = ?')
    .bind(packlisteId, mandantId)
    .first<{ urlaub_id: string }>()
  if (!row?.urlaub_id) return sourceTransportId
  return resolvePackTransportForVacation(db, mandantId, row.urlaub_id, sourceTransportId)
}

/**
 * Bestehende Packlisten-Einträge eines Urlaubs an die aktuelle Transportauswahl anpassen.
 * Ändert nur packlisten_* – nicht die Ausrüstungs-Stammdaten.
 */
export async function remapPackingTransportsForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  transportIds?: string[]
): Promise<void> {
  const packlisteId = await getPacklisteId(db, mandantId, vacationId)
  if (!packlisteId) return

  const vacIds = transportIds ?? (await getVacationTransportIds(db, mandantId, vacationId))
  if (vacIds.length === 0) return

  const vehicles = await getTransportVehicles(db, mandantId)
  const vacSet = new Set(vacIds)

  type TidRow = { id: string; transport_id: string }
  const [normal, temp, pem, pemTemp] = await db.batch([
    db
      .prepare(
        `SELECT id, transport_id FROM packlisten_eintraege
         WHERE packliste_id = ? AND mandant_id = ? AND transport_id IS NOT NULL`
      )
      .bind(packlisteId, mandantId),
    db
      .prepare(
        `SELECT id, transport_id FROM packlisten_eintraege_temporaer
         WHERE packliste_id = ? AND mandant_id = ? AND transport_id IS NOT NULL`
      )
      .bind(packlisteId, mandantId),
    db
      .prepare(
        `SELECT pem.packlisten_eintrag_id AS id, pem.mitreisender_id AS mid, pem.transport_id
         FROM packlisten_eintrag_mitreisende pem
         INNER JOIN packlisten_eintraege pe ON pe.id = pem.packlisten_eintrag_id AND pe.mandant_id = pem.mandant_id
         WHERE pe.packliste_id = ? AND pem.mandant_id = ? AND pem.transport_id IS NOT NULL`
      )
      .bind(packlisteId, mandantId),
    db
      .prepare(
        `SELECT pem.packlisten_eintrag_id AS id, pem.mitreisender_id AS mid, pem.transport_id
         FROM packlisten_eintrag_mitreisende_temporaer pem
         INNER JOIN packlisten_eintraege_temporaer pe ON pe.id = pem.packlisten_eintrag_id AND pe.mandant_id = pem.mandant_id
         WHERE pe.packliste_id = ? AND pem.mandant_id = ? AND pem.transport_id IS NOT NULL`
      )
      .bind(packlisteId, mandantId),
  ])

  const updates: D1PreparedStatement[] = []

  for (const row of (normal?.results ?? []) as TidRow[]) {
    if (vacSet.has(row.transport_id)) continue
    const next = resolveVacationPackTransportId(row.transport_id, vacIds, vehicles)
    if (next && next !== row.transport_id) {
      updates.push(
        db
          .prepare(
            `UPDATE packlisten_eintraege SET transport_id = ?, updated_at = datetime('now') WHERE id = ? AND mandant_id = ?`
          )
          .bind(next, row.id, mandantId)
      )
    }
  }

  for (const row of (temp?.results ?? []) as TidRow[]) {
    if (vacSet.has(row.transport_id)) continue
    const next = resolveVacationPackTransportId(row.transport_id, vacIds, vehicles)
    if (next && next !== row.transport_id) {
      updates.push(
        db
          .prepare(
            `UPDATE packlisten_eintraege_temporaer SET transport_id = ?, updated_at = datetime('now') WHERE id = ? AND mandant_id = ?`
          )
          .bind(next, row.id, mandantId)
      )
    }
  }

  type PemRow = { id: string; mid: string; transport_id: string }
  for (const row of (pem?.results ?? []) as PemRow[]) {
    if (vacSet.has(row.transport_id)) continue
    const next = resolveVacationPackTransportId(row.transport_id, vacIds, vehicles)
    if (next && next !== row.transport_id) {
      updates.push(
        db
          .prepare(
            `UPDATE packlisten_eintrag_mitreisende
             SET transport_id = ?
             WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
          )
          .bind(next, row.id, row.mid, mandantId)
      )
    }
  }

  for (const row of (pemTemp?.results ?? []) as PemRow[]) {
    if (vacSet.has(row.transport_id)) continue
    const next = resolveVacationPackTransportId(row.transport_id, vacIds, vehicles)
    if (next && next !== row.transport_id) {
      updates.push(
        db
          .prepare(
            `UPDATE packlisten_eintrag_mitreisende_temporaer
             SET transport_id = ?
             WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
          )
          .bind(next, row.id, row.mid, mandantId)
      )
    }
  }

  const CHUNK = 40
  for (let i = 0; i < updates.length; i += CHUNK) {
    await db.batch(updates.slice(i, i + CHUNK))
  }
}

/** Defaults für neuen Urlaub schreiben (nur wenn noch keine Auswahl). */
export async function ensureVacationTransportDefaults(
  db: D1Database,
  mandantId: string,
  vacationId: string,
  startdatum: string,
  abfahrtdatum?: string | null
): Promise<string[]> {
  const existing = await getVacationTransportIds(db, mandantId, vacationId)
  if (existing.length > 0) return existing
  const vehicles = await getTransportVehicles(db, mandantId)
  const gruppeIds = await getTransportGruppeIdsForVacation(db, mandantId, vacationId)
  const eligible = filterVehiclesByGruppeIds(vehicles, gruppeIds)
  const dateYmd = vacationActivityDate({ startdatum, abfahrtdatum })
  const ids = defaultTransportIdsForDate(eligible, dateYmd)
  if (ids.length > 0) {
    await setVacationTransports(db, mandantId, vacationId, ids)
  }
  return ids
}

/**
 * Fahrzeug ersetzen: altes schließen, neues anlegen, Ausrüstung + zukünftige Urlaube/Packlisten umbiegen.
 */
export async function replaceTransportVehicle(
  db: D1Database,
  mandantId: string,
  oldId: string,
  tauschdatum: string,
  newInput: TransportVehicleInput
): Promise<{ newId: string } | null> {
  // Altes Fahrzeug muss zum Team gehören; alle Umbiegungen danach betreffen nur dessen Zeilen
  const old = await getTransportVehicleById(db, mandantId, oldId)
  if (!old) return null
  const swap = tauschdatum.trim().slice(0, 10)
  if (!swap) return null

  const oldBis = dayBeforeYmd(swap)
  // Altes Fahrzeug umbenennen, damit Alt und Neu in Listen unterscheidbar bleiben
  const desiredNewName = newInput.name.trim() || old.name
  let archivedName = `${old.name} (bis ${oldBis})`
  if (archivedName === desiredNewName || archivedName === old.name) {
    archivedName = `${old.name} (bis ${oldBis}, ${oldId.slice(0, 8)})`
  }
  try {
    await db
      .prepare('UPDATE transportmittel SET anzeigename = ?, aktiv_bis = ? WHERE id = ? AND mandant_id = ?')
      .bind(archivedName, oldBis, oldId, mandantId)
      .run()
  } catch {
    archivedName = `${old.name} (${oldId.slice(0, 8)})`
    await db
      .prepare('UPDATE transportmittel SET anzeigename = ?, aktiv_bis = ? WHERE id = ? AND mandant_id = ?')
      .bind(archivedName, oldBis, oldId, mandantId)
      .run()
  }

  const newId = await createTransportVehicle(db, mandantId, {
    ...newInput,
    name: desiredNewName,
    fahrzeugtyp: newInput.fahrzeugtyp || old.fahrzeugtyp,
    aktivVon: swap,
    aktivBis: newInput.aktivBis ?? null,
    gruppeId: newInput.gruppeId ?? old.gruppe_id ?? null,
    urlaubStandard: newInput.urlaubStandard ?? old.urlaub_standard ?? false,
  })
  if (!newId) {
    // Rollback Name soweit möglich
    await db
      .prepare('UPDATE transportmittel SET anzeigename = ?, aktiv_bis = NULL WHERE id = ? AND mandant_id = ?')
      .bind(old.name, oldId, mandantId)
      .run()
    return null
  }

  await db
    .prepare('UPDATE transportmittel SET ersetzt_durch_id = ? WHERE id = ? AND mandant_id = ?')
    .bind(newId, oldId, mandantId)
    .run()

  await db
    .prepare(
      `UPDATE transportmittel SET traeger_transport_id = ? WHERE traeger_transport_id = ? AND mandant_id = ?`
    )
    .bind(newId, oldId, mandantId)
    .run()

  // Zukunftige Urlaubs-Zuordnungen umbiegen (Abfahrt/Start >= Tausch)
  // INSERT OR IGNORE + DELETE vermeidet PK-Konflikte, falls das neue Fahrzeug schon gewählt ist
  await db
    .prepare(
      `INSERT OR IGNORE INTO urlaub_transportmittel (urlaub_id, transport_id, mandant_id)
       SELECT urlaub_id, ?, mandant_id
       FROM urlaub_transportmittel
       WHERE transport_id = ? AND mandant_id = ?
         AND urlaub_id IN (
           SELECT id FROM urlaube
           WHERE mandant_id = ? AND COALESCE(NULLIF(TRIM(abfahrtdatum), ''), startdatum) >= ?
         )`
    )
    .bind(newId, oldId, mandantId, mandantId, swap)
    .run()
  await db
    .prepare(
      `DELETE FROM urlaub_transportmittel
       WHERE transport_id = ? AND mandant_id = ?
         AND urlaub_id IN (
           SELECT id FROM urlaube
           WHERE mandant_id = ? AND COALESCE(NULLIF(TRIM(abfahrtdatum), ''), startdatum) >= ?
         )`
    )
    .bind(oldId, mandantId, mandantId, swap)
    .run()

  await db
    .prepare(
      `UPDATE urlaub_mitreisende
       SET transport_id = ?1
       WHERE transport_id = ?2 AND mandant_id = ?3
         AND urlaub_id IN (
           SELECT id FROM urlaube
           WHERE mandant_id = ?3 AND COALESCE(NULLIF(TRIM(abfahrtdatum), ''), startdatum) >= ?4
         )`
    )
    .bind(newId, oldId, mandantId, swap)
    .run()

  await db
    .prepare(
      `UPDATE packlisten_eintraege
       SET transport_id = ?
       WHERE transport_id = ?
         AND packliste_id IN (
           SELECT p.id FROM packlisten p
           INNER JOIN urlaube u ON u.id = p.urlaub_id AND u.mandant_id = ?
           WHERE COALESCE(NULLIF(TRIM(u.abfahrtdatum), ''), u.startdatum) >= ?
         )`
    )
    .bind(newId, oldId, mandantId, swap)
    .run()

  await db
    .prepare(
      `UPDATE packlisten_eintraege_temporaer
       SET transport_id = ?
       WHERE transport_id = ?
         AND packliste_id IN (
           SELECT p.id FROM packlisten p
           INNER JOIN urlaube u ON u.id = p.urlaub_id AND u.mandant_id = ?
           WHERE COALESCE(NULLIF(TRIM(u.abfahrtdatum), ''), u.startdatum) >= ?
         )`
    )
    .bind(newId, oldId, mandantId, swap)
    .run()

  await db
    .prepare(
      `UPDATE packlisten_eintrag_mitreisende
       SET transport_id = ?
       WHERE transport_id = ?
         AND packlisten_eintrag_id IN (
           SELECT pe.id FROM packlisten_eintraege pe
           INNER JOIN packlisten p ON p.id = pe.packliste_id
           INNER JOIN urlaube u ON u.id = p.urlaub_id AND u.mandant_id = ?
           WHERE COALESCE(NULLIF(TRIM(u.abfahrtdatum), ''), u.startdatum) >= ?
         )`
    )
    .bind(newId, oldId, mandantId, swap)
    .run()

  // Ausrüstungs-Stammdaten: alle Zuordnungen auf das neue Fahrzeug umbiegen (nur bei Ersatz)
  await db
    .prepare(
      "UPDATE ausruestungsgegenstaende SET transport_id = ?, updated_at = datetime('now') WHERE transport_id = ? AND mandant_id = ?"
    )
    .bind(newId, oldId, mandantId)
    .run()

  return { newId }
}

/**
 * Abrufen der manuellen Festgewicht-Einträge eines Transportmittels
 */
export async function getTransportVehicleFestgewichtManuell(
  db: D1Database,
  mandantId: string,
  transportId: string
): Promise<TransportVehicleFestgewichtManuell[]> {
  try {
    const result = await db
      .prepare(
        'SELECT * FROM transportmittel_festgewicht_manuell WHERE transport_id = ? AND mandant_id = ? ORDER BY titel'
      )
      .bind(transportId, mandantId)
      .all<TransportVehicleFestgewichtManuell>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching transport vehicle festgewicht manuell:', error)
    return []
  }
}

/**
 * Erstellen eines manuellen Festgewicht-Eintrags
 */
/** `null` auch, wenn das Fahrzeug nicht zum Team gehört (mandant_id kommt vom Fahrzeug) */
export async function createTransportVehicleFestgewichtManuell(
  db: D1Database,
  mandantId: string,
  transportId: string,
  titel: string,
  gewicht: number
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const r = await db
      .prepare(
        `INSERT INTO transportmittel_festgewicht_manuell (id, transport_id, titel, gewicht, mandant_id)
         SELECT ?, t.id, ?, ?, t.mandant_id FROM transportmittel t WHERE t.id = ? AND t.mandant_id = ?`
      )
      .bind(id, titel, gewicht, transportId, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0 ? id : null
  } catch (error) {
    console.error('Error creating transport vehicle festgewicht manuell:', error)
    return null
  }
}

/**
 * Aktualisieren eines manuellen Festgewicht-Eintrags
 */
export async function updateTransportVehicleFestgewichtManuell(
  db: D1Database,
  mandantId: string,
  id: string,
  titel: string,
  gewicht: number
): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        'UPDATE transportmittel_festgewicht_manuell SET titel = ?, gewicht = ? WHERE id = ? AND mandant_id = ?'
      )
      .bind(titel, gewicht, id, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating transport vehicle festgewicht manuell:', error)
    return false
  }
}

/**
 * Löschen eines manuellen Festgewicht-Eintrags
 */
export async function deleteTransportVehicleFestgewichtManuell(
  db: D1Database,
  mandantId: string,
  id: string
): Promise<boolean> {
  try {
    const r = await db
      .prepare('DELETE FROM transportmittel_festgewicht_manuell WHERE id = ? AND mandant_id = ?')
      .bind(id, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting transport vehicle festgewicht manuell:', error)
    return false
  }
}

/**
 * Abrufen der Ausrüstungsgegenstände mit Status "Fest Installiert" für ein Transportmittel.
 * Gesamtgewicht = einzelgewicht × standard_anzahl pro Position.
 */
export async function getEquipmentItemsFestInstalliertByTransport(
  db: D1Database,
  mandantId: string,
  transportId: string
): Promise<Array<{ id: string; was: string; einzelgewicht: number; standard_anzahl: number; gesamtgewicht: number }>> {
  try {
    const result = await db
      .prepare(
        `SELECT id, was, COALESCE(einzelgewicht, 0) as einzelgewicht, COALESCE(standard_anzahl, 1) as standard_anzahl,
                (COALESCE(einzelgewicht, 0) * COALESCE(standard_anzahl, 1)) as gesamtgewicht
         FROM ausruestungsgegenstaende
         WHERE transport_id = ? AND mandant_id = ? AND status = 'Fest Installiert'`
      )
      .bind(transportId, mandantId)
      .all<{ id: string; was: string; einzelgewicht: number; standard_anzahl: number; gesamtgewicht: number }>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching equipment items fest installiert:', error)
    return []
  }
}

/**
 * Festgewicht-Summen für ein Transportmittel (für Übersicht)
 */
export async function getTransportVehicleFestgewichtSums(
  db: D1Database,
  mandantId: string,
  transportId: string
): Promise<{ manuellSum: number; equipmentSum: number; total: number }> {
  let manuellSum = 0
  let equipmentSum = 0
  try {
    const manuell = await db
      .prepare(
        'SELECT COALESCE(SUM(gewicht), 0) as s FROM transportmittel_festgewicht_manuell WHERE transport_id = ? AND mandant_id = ?'
      )
      .bind(transportId, mandantId)
      .first<{ s: number }>()
    manuellSum = manuell?.s ?? 0
  } catch {
    // Tabelle existiert möglicherweise noch nicht
  }
  try {
    const equip = await db
      .prepare(
        `SELECT COALESCE(SUM(einzelgewicht * COALESCE(standard_anzahl, 1)), 0) as s 
         FROM ausruestungsgegenstaende
         WHERE transport_id = ? AND mandant_id = ? AND status = 'Fest Installiert'`
      )
      .bind(transportId, mandantId)
      .first<{ s: number }>()
    equipmentSum = equip?.s ?? 0
  } catch {
    // ignore
  }
  return { manuellSum, equipmentSum, total: manuellSum + equipmentSum }
}

export type TransportVehicleWithFestgewicht = TransportVehicle & { festgewichtTotal: number }

/**
 * Transportmittel mit Festgewicht-Gesamtsumme (für Übersicht)
 * Festgewicht in 2 Batch-Queries (wie getPackStatus), kein N+1 pro Fahrzeug.
 */
export async function getTransportVehiclesWithFestgewicht(
  db: D1Database,
  mandantId: string
): Promise<TransportVehicleWithFestgewicht[]> {
  const vehicles = await getTransportVehicles(db, mandantId)
  const festSums = new Map<string, { manuell: number; equipment: number }>()
  for (const v of vehicles) {
    festSums.set(v.id, { manuell: 0, equipment: 0 })
  }
  try {
    const manuellAll = await db
      .prepare(
        'SELECT transport_id, COALESCE(SUM(gewicht), 0) as s FROM transportmittel_festgewicht_manuell WHERE mandant_id = ? GROUP BY transport_id'
      )
      .bind(mandantId)
      .all<{ transport_id: string; s: number }>()
    for (const r of manuellAll.results || []) {
      const entry = festSums.get(r.transport_id)
      if (entry) entry.manuell = r.s
    }
  } catch {
    // Tabelle existiert möglicherweise noch nicht
  }
  try {
    const equipAll = await db
      .prepare(
        `SELECT transport_id, COALESCE(SUM(einzelgewicht * COALESCE(standard_anzahl, 1)), 0) as s
         FROM ausruestungsgegenstaende
         WHERE mandant_id = ? AND status = 'Fest Installiert' AND transport_id IS NOT NULL GROUP BY transport_id`
      )
      .bind(mandantId)
      .all<{ transport_id: string; s: number }>()
    for (const r of equipAll.results || []) {
      const entry = festSums.get(r.transport_id)
      if (entry) entry.equipment = r.s
    }
  } catch {
    // ignore
  }
  return vehicles.map(v => {
    const s = festSums.get(v.id) ?? { manuell: 0, equipment: 0 }
    return { ...v, festgewichtTotal: s.manuell + s.equipment }
  })
}

function normalizeKatalogLookupText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/['']/g, '')
    .replace(/\s+/g, ' ')
}

/** Best-effort Wohnwagen-Katalog-Lookup nach Hersteller/Modell[/Baujahr]. */
export async function lookupWohnwagenKatalog(
  db: D1Database,
  hersteller: string,
  modell: string,
  baujahr?: number | null
): Promise<WohnwagenKatalogEntry | null> {
  const h = hersteller.trim()
  const m = modell.trim()
  if (!h || !m) return null
  try {
    let rows: Record<string, unknown>[] = []
    try {
      const result = await db.prepare(`SELECT * FROM wohnwagen_katalog`).all<Record<string, unknown>>()
      rows = result.results ?? []
    } catch {
      const result = await db
        .prepare(
          `SELECT id, hersteller, modell, baujahr_von, baujahr_bis, laenge_m, breite_m, grundriss_json
           FROM wohnwagen_katalog`
        )
        .all<Record<string, unknown>>()
      rows = result.results ?? []
    }
    if (rows.length === 0) return null

    const nh = normalizeKatalogLookupText(h)
    const nm = normalizeKatalogLookupText(m)
    const year =
      baujahr != null && Number.isFinite(baujahr) ? Math.round(Number(baujahr)) : null

    type Scored = { score: number; row: Record<string, unknown> }
    const scored: Scored[] = []
    for (const row of rows) {
      const rh = normalizeKatalogLookupText(String(row.hersteller ?? ''))
      const rm = normalizeKatalogLookupText(String(row.modell ?? ''))
      let score = 0
      if (rh === nh) score += 40
      else if (rh.includes(nh) || nh.includes(rh)) score += 25
      else continue

      if (rm === nm) score += 50
      else if (rm.includes(nm) || nm.includes(rm)) score += 30
      else continue

      if (year != null) {
        const von = row.baujahr_von != null ? Number(row.baujahr_von) : null
        const bis = row.baujahr_bis != null ? Number(row.baujahr_bis) : null
        if (von != null && bis != null && year >= von && year <= bis) score += 20
        else if (von != null && bis == null && year >= von) score += 10
        else if (bis != null && von == null && year <= bis) score += 10
      }
      scored.push({ score, row })
    }
    scored.sort((a, b) => b.score - a.score)
    const best = scored[0]
    if (!best || best.score < 55) return null
    return {
      id: String(best.row.id),
      hersteller: String(best.row.hersteller),
      modell: String(best.row.modell),
      baujahr_von: best.row.baujahr_von != null ? Number(best.row.baujahr_von) : null,
      baujahr_bis: best.row.baujahr_bis != null ? Number(best.row.baujahr_bis) : null,
      laenge_m: Number(best.row.laenge_m),
      breite_m: Number(best.row.breite_m),
      grundriss_json:
        best.row.grundriss_json != null ? String(best.row.grundriss_json) : null,
      source_url: best.row.source_url != null ? String(best.row.source_url) : null,
      grundriss_bild_url:
        best.row.grundriss_bild_url != null ? String(best.row.grundriss_bild_url) : null,
      r2_object_key: best.row.r2_object_key != null ? String(best.row.r2_object_key) : null,
      content_type: best.row.content_type != null ? String(best.row.content_type) : null,
      refreshed_at: best.row.refreshed_at != null ? String(best.row.refreshed_at) : null,
      notes: best.row.notes != null ? String(best.row.notes) : null,
    }
  } catch (error) {
    console.error('Error looking up wohnwagen katalog:', error)
    return null
  }
}
