/**
 * Extras des Einrichtungsassistenten und ihre Erinnerung auf „Heute“ (docs/konzept-onboarding.md).
 * Ob ein Extra erledigt ist, ergibt sich aus den Daten selbst – nur „Funktionen“ braucht einen Merker, weil
 * auch „nichts einschalten“ eine Antwort ist. Teams ohne `onboarding.stand` stammen aus der Zeit vor dem
 * Assistenten und bekommen nichts angeboten.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import {
  EXTRAS,
  SCHAETZGEWICHTE,
  type EinrichtungExtra,
  type EinrichtungExtras,
  type EinrichtungHinweise,
  type EinrichtungMitpacker,
  type Extra,
} from '@/lib/einrichtung'
import { canManageModule, canManageStammdaten, type Akteur } from '@/lib/faehigkeiten'
import { MODULE, modulPlattformVerfuegbar, type Modul } from '@/lib/module'
import { APP_EINSTELLUNG } from './app-einstellungen'
import { ladeStand, type EinrichtungStand } from './einrichtung'
import { resolveDefaultGruppeId } from './mitreisende'
import { TRANSPORT_NAME_SQL } from './transport-name'
import { EINLADUNG_GUELTIG_SQL } from './users'

/** Handelnde Person im aktiven Team – passt auf `UserContext` */
export type ExtrasPerson = Pick<Akteur, 'role'> & { userId: string; mandantId: string }
type Umgebung = Record<string, unknown>

const jaNein = (wert: unknown) => Number(wert ?? 0) === 1

async function ermittleExtras(
  db: D1Database,
  person: ExtrasPerson,
  stand: EinrichtungStand,
  env: Umgebung
): Promise<EinrichtungExtras> {
  const { mandantId, userId } = person
  const verwaltet = canManageStammdaten(person)
  const darfSchalten = canManageModule(person)
  const gruppeId = verwaltet ? await resolveDefaultGruppeId(db, mandantId, true) : null

  const heimat = db.prepare('SELECT heimat_lat IS NOT NULL AS da FROM users WHERE id = ?').bind(userId)
  const schalter = db.prepare('SELECT modul, aktiv, gesperrt FROM mandant_module WHERE mandant_id = ?').bind(mandantId)
  const [heimatRes, modulRes, personenRes, urlaubRes] = await db.batch(
    verwaltet
      ? [
          heimat,
          schalter,
          db
            .prepare(
              `SELECT m.id, m.name, m.personentyp,
                 EXISTS (SELECT 1 FROM mandant_mitglieder mm
                         WHERE mm.mandant_id = m.mandant_id AND mm.mitreisender_id = m.id) AS verknuepft,
                 EXISTS (SELECT 1 FROM einladungen e
                         WHERE e.mandant_id = m.mandant_id AND e.mitreisender_id = m.id
                           AND e.angenommen_am IS NULL AND ${EINLADUNG_GUELTIG_SQL}) AS eingeladen
               FROM mitreisende m WHERE m.mandant_id = ? AND m.gruppe_id = ? ORDER BY m.name`
            )
            .bind(mandantId, gruppeId),
          db.prepare('SELECT EXISTS (SELECT 1 FROM urlaube WHERE mandant_id = ?) AS da').bind(mandantId),
        ]
      : [heimat, schalter]
  )

  const zeilen = new Map(
    ((modulRes?.results ?? []) as Array<{ modul: string; aktiv: number; gesperrt: number }>).map((z) => [z.modul, z])
  )
  const waehlbar = MODULE.filter((m) => !jaNein(zeilen.get(m)?.gesperrt) && modulPlattformVerfuegbar(m, env))
  const aktiv = (m: Modul) => jaNein(zeilen.get(m)?.aktiv)
  const personen: EinrichtungMitpacker[] = (
    (personenRes?.results ?? []) as Array<{
      id: string
      name: string
      personentyp: string
      verknuepft: number
      eingeladen: number
    }>
  ).map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.personentyp === 'kind',
    verknuepft: jaNein(p.verknuepft),
    eingeladen: jaNein(p.eingeladen),
  }))

  const gilt: Record<Extra, boolean> = {
    // Koordinaten kommen nur aus der Google-Adresssuche; einschalten darf das Modul nur der Inhaber
    heimatadresse: waehlbar.includes('google_dienste') && (darfSchalten || aktiv('google_dienste')),
    funktionen: darfSchalten && waehlbar.length > 0,
    mitpacker: personen.length > 1,
    urlaub: verwaltet,
  }
  const erledigt: Record<Extra, boolean> = {
    // Die Adresse gehört zum Konto, Google zum Team: In einem neuen Team fehlt sonst die Zustimmung, und ohne
    // sie gibt es trotz bekannter Adresse keine Strecken
    heimatadresse: jaNein((heimatRes?.results?.[0] as { da?: number } | undefined)?.da) && aktiv('google_dienste'),
    funktionen: !!stand.funktionenGewaehlt || MODULE.some((m) => m !== 'google_dienste' && aktiv(m)),
    mitpacker: personen.some((p) => p.eingeladen) || personen.filter((p) => p.verknuepft).length > 1,
    urlaub: jaNein((urlaubRes?.results?.[0] as { da?: number } | undefined)?.da),
  }
  const extras: EinrichtungExtra[] = EXTRAS.filter((e) => gilt[e]).map((extra) => ({ extra, erledigt: erledigt[extra] }))
  return {
    reiseart: stand.reiseart ?? null,
    extras,
    personen,
    module: darfSchalten ? waehlbar.map((modul) => ({ modul, aktiv: aktiv(modul) })) : [],
    moduleEingeschraenkt: waehlbar.length < MODULE.length,
  }
}

/** Alles für die Extras im Assistenten; ohne Einrichtungsstand (Bestandsteam) keine Extras */
export async function ladeExtras(db: D1Database, person: ExtrasPerson, env: Umgebung): Promise<EinrichtungExtras> {
  const stand = await ladeStand(db, person.mandantId)
  const daten = await ermittleExtras(db, person, stand, env)
  return Object.keys(stand).length > 0 ? daten : { ...daten, extras: [] }
}

/** Fahrzeuge, die noch genau die Schätzwerte tragen – mit echten Gewichten verschwindet der Hinweis von selbst */
async function geschaetzteFahrzeuge(db: D1Database, mandantId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const { results } = await db
    .prepare(
      `SELECT ${TRANSPORT_NAME_SQL} AS name, t.zul_gesamtgewicht, t.eigengewicht FROM transportmittel t
       WHERE t.mandant_id = ? AND t.aktiv_bis IS NULL AND t.id IN (SELECT value FROM json_each(?))
       ORDER BY 1`
    )
    .bind(mandantId, JSON.stringify(ids))
    .all<{ name: string; zul_gesamtgewicht: number; eigengewicht: number }>()
  return (results ?? [])
    .filter((f) =>
      Object.values(SCHAETZGEWICHTE).some(
        (s) => s.zulGesamtgewicht === f.zul_gesamtgewicht && s.eigengewicht === f.eigengewicht
      )
    )
    .map((f) => f.name)
}

/** Offenes für „Heute“; `null`, wenn nichts offen ist. Bestandsteams kosten nur eine Abfrage */
export async function ladeEinrichtungHinweise(
  db: D1Database,
  person: ExtrasPerson,
  env: Umgebung
): Promise<EinrichtungHinweise | null> {
  const stand = await ladeStand(db, person.mandantId)
  if (Object.keys(stand).length === 0) return null
  const [extras, geschaetzt] = await Promise.all([
    stand.ausgeblendet?.[person.userId]
      ? []
      : ermittleExtras(db, person, stand, env).then((d) => d.extras.filter((e) => !e.erledigt).map((e) => e.extra)),
    canManageStammdaten(person) ? geschaetzteFahrzeuge(db, person.mandantId, stand.gewichteGeschaetzt ?? []) : [],
  ])
  return extras.length > 0 || geschaetzt.length > 0 ? { extras, geschaetzt } : null
}

/** Einzelnen Wert im Stand setzen, ohne gleichzeitige Änderungen anderer zu überschreiben */
function setzeImStand(db: D1Database, mandantId: string, pfad: string, wert: unknown) {
  return db
    .prepare(
      `UPDATE app_einstellungen SET wert = json_set(wert, ?, json(?)), updated_at = datetime('now')
       WHERE mandant_id = ? AND schluessel = ?`
    )
    .bind(pfad, JSON.stringify(wert), mandantId, APP_EINSTELLUNG.onboardingStand)
}

export async function blendeExtrasAus(db: D1Database, person: ExtrasPerson): Promise<void> {
  await setzeImStand(db, person.mandantId, `$.ausgeblendet."${person.userId}"`, true).run()
}

/** „Passt so“: Die Schätzwerte gelten als bestätigt */
export async function bestaetigeGewichte(db: D1Database, mandantId: string): Promise<void> {
  await setzeImStand(db, mandantId, '$.gewichteGeschaetzt', []).run()
}

/**
 * Auswahl im Schritt „Funktionen“ speichern: genannte Module an, übrige wählbare aus. Ist eines davon
 * inzwischen gesperrt oder nicht eingerichtet, wird nichts gespeichert (409).
 */
export async function speichereFunktionen(
  db: D1Database,
  person: ExtrasPerson,
  gewaehlt: Modul[],
  env: Umgebung
): Promise<void> {
  const { module } = await ladeExtras(db, person, env)
  const waehlbar = module.map((m) => m.modul)
  if (gewaehlt.some((m) => !waehlbar.includes(m))) {
    throw new ApiError(409, 'conflict', 'Eine der Funktionen ist nicht mehr freigegeben. Bitte die Auswahl prüfen.')
  }
  await db.batch([
    ...module
      .filter((m) => m.aktiv !== gewaehlt.includes(m.modul))
      .map((m) =>
        db
          .prepare(
            `INSERT INTO mandant_module (mandant_id, modul, aktiv) VALUES (?, ?, ?)
             ON CONFLICT (mandant_id, modul) DO UPDATE SET aktiv = excluded.aktiv, updated_at = datetime('now')
             WHERE mandant_module.gesperrt = 0`
          )
          .bind(person.mandantId, m.modul, m.aktiv ? 0 : 1)
      ),
    setzeImStand(db, person.mandantId, '$.funktionenGewaehlt', true),
  ])
}
