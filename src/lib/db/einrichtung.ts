/**
 * Einrichtungsassistent für neue Teams: Stand und Speichern der Schritte Reiseart, Personen, Fahrzeuge.
 * Jeder Schritt ist ein D1-Batch und lässt sich wiederholen (Zurückgehen, doppeltes Absenden), ohne etwas
 * doppelt anzulegen. Die Ausrüstung legt `starter-ausruestung.ts` an.
 */
import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import {
  FAHRZEUGROLLEN,
  ROLLEN_JE_REISEART,
  TYPEN_JE_ROLLE,
  type EinrichtungDaten,
  type Fahrzeuggewichte,
  type Fahrzeugrolle,
} from '@/lib/einrichtung'
import type { Reiseart } from '@/lib/katalog/starter-katalog'
import { iconKeyFromFahrzeugtyp } from '@/lib/transport-types'
import { APP_EINSTELLUNG, appEinstellungAnweisung, getAppEinstellung } from './app-einstellungen'
import { getMitreisende, getMitreisendenGruppen, resolveDefaultGruppeId } from './mitreisende'
import { getTransportVehicles, isTransportVehicleInUse } from './transport'
import type { TransportVehicle } from './types'

/** Wert von `onboarding.stand` in `app_einstellungen` */
export interface EinrichtungStand {
  reiseart?: Reiseart
  schritt?: number
  /** Vom Assistenten angelegte Fahrzeuge – nur diese räumt er bei geänderter Reiseart wieder weg */
  angelegt?: Partial<Record<Fahrzeugrolle, string>>
  /** Fahrzeuge mit Schätzwerten statt echter Gewichte */
  gewichteGeschaetzt?: string[]
  /** Extras: „Funktionen“ hat der Inhaber ausgewählt */
  funktionenGewaehlt?: boolean
  /** Wer die Extras auf „Heute“ ausgeblendet hat (Benutzer-ID) */
  ausgeblendet?: Record<string, boolean>
}

export async function ladeStand(db: D1Database, mandantId: string): Promise<EinrichtungStand> {
  return (await getAppEinstellung<EinrichtungStand>(db, mandantId, APP_EINSTELLUNG.onboardingStand)) ?? {}
}

const standAnweisung = (db: D1Database, mandantId: string, stand: EinrichtungStand) =>
  appEinstellungAnweisung(db, mandantId, APP_EINSTELLUNG.onboardingStand, stand)

/** Fahrzeug je Rolle: vom Assistenten angelegt, sonst ein vorhandenes, nicht ausgemustertes passenden Typs */
function fahrzeugeJeRolle(
  stand: EinrichtungStand,
  fahrzeuge: TransportVehicle[]
): Partial<Record<Fahrzeugrolle, TransportVehicle>> {
  const treffer: Partial<Record<Fahrzeugrolle, TransportVehicle>> = {}
  for (const rolle of FAHRZEUGROLLEN) {
    const typen: readonly string[] = TYPEN_JE_ROLLE[rolle]
    const f =
      fahrzeuge.find((v) => v.id === stand.angelegt?.[rolle]) ??
      fahrzeuge.find((v) => !v.aktiv_bis && !v.ersetzt_durch_id && typen.includes(v.fahrzeugtyp ?? ''))
    if (f) treffer[rolle] = f
  }
  return treffer
}

export async function ladeEinrichtung(db: D1Database, mandantId: string): Promise<EinrichtungDaten> {
  const [stand, gruppen, gruppeId, personen, fahrzeuge] = await Promise.all([
    ladeStand(db, mandantId),
    getMitreisendenGruppen(db, mandantId),
    resolveDefaultGruppeId(db, mandantId, true),
    getMitreisende(db, mandantId),
    getTransportVehicles(db, mandantId),
  ])
  const jeRolle = fahrzeugeJeRolle(stand, fahrzeuge)
  const geschaetzt = new Set(stand.gewichteGeschaetzt)
  return {
    reiseart: stand.reiseart ?? null,
    schritt: stand.schritt ?? 0,
    haushaltName: gruppen.find((g) => g.id === gruppeId)?.name ?? '',
    personen: personen
      .filter((p) => p.gruppe_id === gruppeId)
      .map((p) => ({ id: p.id, name: p.name, kind: p.personentyp === 'kind', verknuepft: !!p.user_id })),
    fahrzeuge: Object.fromEntries(
      Object.entries(jeRolle).map(([rolle, f]) => [
        rolle,
        { id: f.id, name: f.name, zulGesamtgewicht: f.zul_gesamtgewicht, eigengewicht: f.eigengewicht },
      ])
    ),
    gewichteGeschaetzt: Object.values(jeRolle).some((f) => geschaetzt.has(f.id)),
  }
}

export async function speichereReiseart(db: D1Database, mandantId: string, reiseart: Reiseart): Promise<void> {
  const stand = await ladeStand(db, mandantId)
  await standAnweisung(db, mandantId, { ...stand, reiseart, schritt: 2 }).run()
}

/**
 * Haushalt umbenennen und seine Personen speichern. Neue Personen bringen ihre ID mit (vom Client erzeugt),
 * damit ein wiederholtes Absenden niemanden doppelt anlegt. Entfernt wird nur, wer ausdrücklich genannt ist.
 */
export async function speicherePersonen(
  db: D1Database,
  mandantId: string,
  eingabe: { haushaltName: string; personen: Array<{ id: string; name: string; kind: boolean }>; entfernt: string[] }
): Promise<void> {
  const [stand, vorhandeneGruppe, alle] = await Promise.all([
    ladeStand(db, mandantId),
    resolveDefaultGruppeId(db, mandantId, true),
    getMitreisende(db, mandantId),
  ])
  const gruppeId = vorhandeneGruppe ?? crypto.randomUUID()
  const imTeam = new Map(alle.map((p) => [p.id, p]))
  const anweisungen: D1PreparedStatement[] = [
    vorhandeneGruppe
      ? db
          .prepare('UPDATE mitreisenden_gruppe SET name = ? WHERE id = ? AND mandant_id = ?')
          .bind(eingabe.haushaltName, gruppeId, mandantId)
      : db
          .prepare(
            `INSERT INTO mitreisenden_gruppe (id, name, sort_order, ist_standard_familie, urlaub_standard_mitnehmen, mandant_id)
             VALUES (?, ?, 0, 1, 1, ?)`
          )
          .bind(gruppeId, eingabe.haushaltName, mandantId),
  ]

  for (const p of eingabe.personen) {
    const alt = imTeam.get(p.id)
    if (!alt) {
      anweisungen.push(
        db
          .prepare(
            `INSERT INTO mitreisende (id, name, is_default_member, gruppe_id, personentyp, mandant_id)
             VALUES (?, ?, 1, ?, ?, ?)`
          )
          .bind(p.id, p.name, gruppeId, p.kind ? 'kind' : 'erwachsen', mandantId)
      )
      continue
    }
    if (alt.gruppe_id !== gruppeId) throw new ApiError(404, 'not_found', 'Mitreisender nicht gefunden')
    // Personentyp verknüpfter Konten bleibt: davon hängen deren Rechte ab
    const typ = alt.user_id ? alt.personentyp : p.kind ? 'kind' : 'erwachsen'
    anweisungen.push(
      db
        .prepare('UPDATE mitreisende SET name = ?, personentyp = ? WHERE id = ? AND mandant_id = ?')
        .bind(p.name, typ, p.id, mandantId)
    )
  }

  for (const id of eingabe.entfernt) {
    const alt = imTeam.get(id)
    if (!alt || alt.gruppe_id !== gruppeId) continue // schon weg oder nicht aus diesem Haushalt
    if (alt.user_id) {
      throw new ApiError(409, 'conflict', 'Mit dieser Person ist ein Benutzerkonto verknüpft')
    }
    anweisungen.push(
      db
        .prepare(
          `DELETE FROM mitreisende WHERE id = ?1 AND mandant_id = ?2
             AND NOT EXISTS (SELECT 1 FROM mandant_mitglieder WHERE mandant_id = ?2 AND mitreisender_id = ?1)`
        )
        .bind(id, mandantId)
    )
  }

  anweisungen.push(standAnweisung(db, mandantId, { ...stand, schritt: 3 }))
  await db.batch(anweisungen)
}

/** Freier Name im Team: „Auto“, sonst „Auto 2“ … (Namen sind je Team eindeutig) */
function freierName(wunsch: string, vergeben: Set<string>): string {
  let name = wunsch
  for (let n = 2; vergeben.has(name); n++) name = `${wunsch} ${n}`
  vergeben.add(name)
  return name
}

/** Fahrzeuge der gewählten Reiseart anlegen bzw. aktualisieren; sie sind in jedem neuen Urlaub vorausgewählt */
export async function speichereFahrzeuge(
  db: D1Database,
  mandantId: string,
  eingabe: { fahrzeuge: Array<{ rolle: Fahrzeugrolle; name: string } & Fahrzeuggewichte>; geschaetzt: boolean }
): Promise<void> {
  const [stand, gruppeId, vorhandene] = await Promise.all([
    ladeStand(db, mandantId),
    resolveDefaultGruppeId(db, mandantId, true),
    getTransportVehicles(db, mandantId),
  ])
  if (!stand.reiseart) throw new ApiError(409, 'conflict', 'Bitte zuerst die Reiseart wählen')
  const rollen = ROLLEN_JE_REISEART[stand.reiseart]
  const eingaben = new Map(eingabe.fahrzeuge.map((f) => [f.rolle, f]))
  if (eingaben.size !== rollen.length || !rollen.every((r) => eingaben.has(r))) {
    throw new ApiError(400, 'validation', 'Die Fahrzeuge passen nicht zur Reiseart')
  }

  const jeRolle = fahrzeugeJeRolle(stand, vorhandene)
  const vergeben = new Set(vorhandene.map((v) => v.name))
  const angelegt = { ...stand.angelegt }
  const ids: string[] = []
  const anweisungen: D1PreparedStatement[] = []

  for (const rolle of rollen) {
    const f = eingaben.get(rolle)!
    const alt = jeRolle[rolle]
    if (alt) {
      ids.push(alt.id)
      anweisungen.push(
        db
          .prepare(
            `UPDATE transportmittel SET zul_gesamtgewicht = ?, eigengewicht = ?, urlaub_standard = 1
             WHERE id = ? AND mandant_id = ?`
          )
          .bind(f.zulGesamtgewicht, f.eigengewicht, alt.id, mandantId)
      )
      continue
    }
    const id = crypto.randomUUID()
    const typ = TYPEN_JE_ROLLE[rolle][0]
    ids.push(id)
    angelegt[rolle] = id
    anweisungen.push(
      db
        .prepare(
          // `name` ist nur ein technischer Wert, siehe transport-name.ts
          `INSERT INTO transportmittel
             (id, name, anzeigename, icon, fahrzeugtyp, zul_gesamtgewicht, eigengewicht, gruppe_id, urlaub_standard, mandant_id)
           VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8)`
        )
        .bind(
          id,
          freierName(f.name, vergeben),
          iconKeyFromFahrzeugtyp(typ),
          typ,
          f.zulGesamtgewicht,
          f.eigengewicht,
          gruppeId,
          mandantId
        )
    )
  }

  // Reiseart gewechselt: vom Assistenten angelegte, nicht mehr passende Fahrzeuge aufräumen
  for (const rolle of FAHRZEUGROLLEN) {
    const id = angelegt[rolle]
    if (!id || rollen.includes(rolle)) continue
    if (await isTransportVehicleInUse(db, mandantId, id)) {
      anweisungen.push(
        db.prepare('UPDATE transportmittel SET urlaub_standard = 0 WHERE id = ? AND mandant_id = ?').bind(id, mandantId)
      )
    } else {
      anweisungen.push(db.prepare('DELETE FROM transportmittel WHERE id = ? AND mandant_id = ?').bind(id, mandantId))
      delete angelegt[rolle]
    }
  }

  anweisungen.push(
    standAnweisung(db, mandantId, {
      ...stand,
      schritt: 4,
      angelegt,
      gewichteGeschaetzt: eingabe.geschaetzt ? ids : [],
    })
  )
  await db.batch(anweisungen)
}
