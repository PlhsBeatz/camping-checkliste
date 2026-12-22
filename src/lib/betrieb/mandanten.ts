/**
 * Mandantenverwaltung des Betreibers (#410). Nur Stammdaten der Teams (Name, Status, Lizenz) und
 * E-Mail/Rolle der Mitglieder (#502) – nie Inhalte eines Teams. Kann später in einen eigenen Worker umziehen.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { protokollAnweisung, type Betreiber } from './protokoll'
import { EINLADUNG_GUELTIG_TAGE } from '@/lib/db/users'
import { normalizeUserRole } from '@/lib/mandanten/legacy-rollen'
import type { UserRole } from '@/lib/user-roles'

export type MandantStatus = 'aktiv' | 'gesperrt' | 'loeschung_angefordert'

export interface BetriebMandant {
  id: string
  name: string
  status: MandantStatus
  zeitzone: string
  lizenz: string | null
  lizenz_bis: string | null
  erstellt_am: string
  /** Bei `loeschung_angefordert`: ab diesem Tag wird endgültig gelöscht */
  loeschen_ab: string | null
  /** Letzter Tag mit Aktivität eines Mitglieds (UTC) */
  zuletzt_aktiv: string | null
  /** Zuletzt ermittelter Speicher in R2 (`null`: noch nie ermittelt) */
  speicher_bytes: number | null
  speicher_dateien: number | null
  speicher_stand: string | null
  mitglieder: number
}

/** Mitglied eines Teams aus Sicht des Betreibers: nur Konto und Rolle, keine Personendaten des Teams */
export interface BetriebMitglied {
  id: string
  email: string
  rolle: UserRole
}

/** Suchergebnis: Team mit den Mitgliedern, deren E-Mail-Adresse zur Suche passt */
export interface BetriebMandantTreffer extends BetriebMandant {
  treffer?: BetriebMitglied[]
}

const MANDANT_SQL = `SELECT m.id, m.name, m.status, m.zeitzone, m.lizenz, m.lizenz_bis, m.erstellt_am, m.loeschen_ab,
              m.zuletzt_aktiv, m.speicher_bytes, m.speicher_dateien, m.speicher_stand,
              (SELECT COUNT(*) FROM mandant_mitglieder mm WHERE mm.mandant_id = m.id) AS mitglieder
       FROM mandanten m`

/** Inhaber zuerst, danach nach Rang und Adresse */
const MITGLIEDER_SORTIERUNG = `CASE mm.rolle WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, u.email`

function zuMitglied(r: { id: string; email: string; rolle: string }): BetriebMitglied[] {
  const rolle = normalizeUserRole(r.rolle)
  return rolle ? [{ id: r.id, email: r.email, rolle }] : []
}

export async function listeMandanten(db: D1Database): Promise<BetriebMandant[]> {
  const { results } = await db
    .prepare(`${MANDANT_SQL} ORDER BY m.name COLLATE NOCASE, m.id`)
    .all<BetriebMandant>()
  return results ?? []
}

export async function ladeMandant(db: D1Database, id: string): Promise<BetriebMandant | null> {
  return db.prepare(`${MANDANT_SQL} WHERE m.id = ?`).bind(id).first<BetriebMandant>()
}

/**
 * Teams nach Name oder E-Mail-Adresse eines Mitglieds suchen – unabhängig von dessen Rolle (#502).
 * Namen vergleicht JS (SQLite kennt Groß-/Kleinschreibung nur für ASCII, nicht für Umlaute); Adressen
 * per `instr` statt `LIKE`: keine Platzhalter zu maskieren und kein 50-Byte-Limit für Muster in D1.
 */
export async function sucheMandanten(db: D1Database, suche: string): Promise<BetriebMandantTreffer[]> {
  const q = suche.trim().toLowerCase()
  if (!q) return listeMandanten(db)
  const [teams, { results }] = await Promise.all([
    listeMandanten(db),
    db
      .prepare(
        `SELECT mm.mandant_id, u.id, u.email, mm.rolle
         FROM mandant_mitglieder mm JOIN users u ON u.id = mm.user_id
         WHERE instr(lower(u.email), ?) > 0
         ORDER BY ${MITGLIEDER_SORTIERUNG}`
      )
      .bind(q)
      .all<{ mandant_id: string; id: string; email: string; rolle: string }>(),
  ])
  const treffer = new Map<string, BetriebMitglied[]>()
  for (const r of results ?? []) {
    treffer.set(r.mandant_id, [...(treffer.get(r.mandant_id) ?? []), ...zuMitglied(r)])
  }
  return teams.flatMap((m) => {
    const mitglieder = treffer.get(m.id)
    if (mitglieder?.length) return [{ ...m, treffer: mitglieder }]
    return m.name.toLowerCase().includes(q) ? [m] : []
  })
}

/** Team mit seinen Mitgliedern für die Detailseite (#502); `null`, wenn es das Team nicht gibt */
export async function ladeMandantDetail(
  db: D1Database,
  id: string
): Promise<{ mandant: BetriebMandant; mitglieder: BetriebMitglied[] } | null> {
  const mandant = await ladeMandant(db, id)
  if (!mandant) return null
  const { results } = await db
    .prepare(
      `SELECT u.id, u.email, mm.rolle
       FROM mandant_mitglieder mm JOIN users u ON u.id = mm.user_id
       WHERE mm.mandant_id = ?
       ORDER BY ${MITGLIEDER_SORTIERUNG}`
    )
    .bind(id)
    .all<{ id: string; email: string; rolle: string }>()
  return { mandant, mitglieder: (results ?? []).flatMap(zuMitglied) }
}

/**
 * Neues Team samt Grundausstattung: mindestens ein Standard-Haushalt, der beim Urlaub mitgenommen
 * wird – sonst kann der Inhaber keine erste Person anlegen (#450). Auch fürs Onboarding (#256).
 */
export async function legeMandantAn(
  db: D1Database,
  betreiber: Betreiber | null,
  opts: { name: string; zeitzone?: string; standardHaushaltName: string }
): Promise<string> {
  const id = `mandant_${crypto.randomUUID()}`
  const anweisungen = [
    db
      .prepare(`INSERT INTO mandanten (id, name, zeitzone) VALUES (?, ?, ?)`)
      .bind(id, opts.name.trim(), opts.zeitzone ?? 'Europe/Berlin'),
    db
      .prepare(
        `INSERT INTO mitreisenden_gruppe (id, name, sort_order, ist_standard_familie, urlaub_standard_mitnehmen, mandant_id)
         VALUES (?, ?, 0, 1, 1, ?)`
      )
      .bind(crypto.randomUUID(), opts.standardHaushaltName, id),
  ]
  if (betreiber) anweisungen.push(protokollAnweisung(db, betreiber, 'mandant_angelegt', id, { name: opts.name.trim() }))
  await db.batch(anweisungen)
  return id
}

/** Name und/oder Status (aktiv/gesperrt) ändern; `null`, wenn es das Team nicht gibt */
export async function aendereMandant(
  db: D1Database,
  betreiber: Betreiber,
  id: string,
  aenderung: { name?: string; status?: 'aktiv' | 'gesperrt' }
): Promise<BetriebMandant | null> {
  const vorher = await ladeMandant(db, id)
  if (!vorher) return null
  const anweisungen = []
  const name = aenderung.name?.trim()
  if (name && name !== vorher.name) {
    anweisungen.push(db.prepare('UPDATE mandanten SET name = ? WHERE id = ?').bind(name, id))
    anweisungen.push(protokollAnweisung(db, betreiber, 'mandant_umbenannt', id, { alt: vorher.name, neu: name }))
  }
  if (aenderung.status && aenderung.status !== vorher.status) {
    // Ein zur Löschung vorgemerktes Team wird hier nicht still reaktiviert (eigener Ablauf)
    if (vorher.status === 'loeschung_angefordert') return vorher
    anweisungen.push(db.prepare('UPDATE mandanten SET status = ? WHERE id = ?').bind(aenderung.status, id))
    anweisungen.push(
      protokollAnweisung(db, betreiber, aenderung.status === 'gesperrt' ? 'mandant_gesperrt' : 'mandant_entsperrt', id)
    )
  }
  if (anweisungen.length > 0) await db.batch(anweisungen)
  return ladeMandant(db, id)
}

/** Lizenz und Ablaufdatum setzen (leer = keine) */
export async function setzeLizenz(
  db: D1Database,
  betreiber: Betreiber,
  id: string,
  lizenz: { lizenz: string | null; lizenz_bis: string | null }
): Promise<BetriebMandant | null> {
  const vorher = await ladeMandant(db, id)
  if (!vorher) return null
  if (vorher.lizenz === lizenz.lizenz && vorher.lizenz_bis === lizenz.lizenz_bis) return vorher
  await db.batch([
    db.prepare('UPDATE mandanten SET lizenz = ?, lizenz_bis = ? WHERE id = ?').bind(lizenz.lizenz, lizenz.lizenz_bis, id),
    protokollAnweisung(db, betreiber, 'lizenz_gesetzt', id, {
      lizenz: lizenz.lizenz,
      lizenz_bis: lizenz.lizenz_bis,
    }),
  ])
  return ladeMandant(db, id)
}

/**
 * Inhaber einladen: legt die Person im Standard-Haushalt des Teams an und erzeugt eine Einladung,
 * deren Annahme die Rolle „Inhaber“ vergibt. Gibt das Einladungs-Token zurück.
 */
export async function ladeInhaberEin(
  db: D1Database,
  betreiber: Betreiber,
  mandantId: string,
  name: string
): Promise<{ token: string } | null> {
  const team = await db
    .prepare(
      `SELECT m.id, (SELECT g.id FROM mitreisenden_gruppe g WHERE g.mandant_id = m.id
                     ORDER BY g.ist_standard_familie DESC, g.sort_order, g.id LIMIT 1) AS gruppe_id
       FROM mandanten m WHERE m.id = ? AND m.status = 'aktiv'`
    )
    .bind(mandantId)
    .first<{ id: string; gruppe_id: string | null }>()
  if (!team?.gruppe_id) return null
  const mitreisenderId = crypto.randomUUID()
  const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '')
  await db.batch([
    db
      .prepare(
        `INSERT INTO mitreisende (id, name, is_default_member, gruppe_id, personentyp, mandant_id)
         VALUES (?, ?, 1, ?, 'erwachsen', ?)`
      )
      .bind(mitreisenderId, name.trim(), team.gruppe_id, mandantId),
    db
      .prepare(
        `INSERT INTO einladungen (id, token, mandant_id, mitreisender_id, role, erstellt_von, als_inhaber, ablauf)
         VALUES (?, ?, ?, ?, 'admin', ?, 1, datetime('now', '+${EINLADUNG_GUELTIG_TAGE} days'))`
      )
      .bind(crypto.randomUUID(), token, mandantId, mitreisenderId, betreiber.userId),
    protokollAnweisung(db, betreiber, 'inhaber_eingeladen', mandantId, { name: name.trim() }),
  ])
  return { token }
}

/** Frist bis zum endgültigen Löschen */
export const LOESCHFRIST_TAGE = 30

/** Team zur Löschung vormerken: sofort gesperrt, endgültig ab `heute + Frist` */
export async function fordereLoeschungAn(
  db: D1Database,
  betreiber: Betreiber,
  id: string,
  heute: string
): Promise<BetriebMandant | null> {
  const vorher = await ladeMandant(db, id)
  if (!vorher) return null
  if (vorher.status === 'loeschung_angefordert') return vorher
  const ab = new Date(`${heute}T00:00:00Z`)
  ab.setUTCDate(ab.getUTCDate() + LOESCHFRIST_TAGE)
  const loeschenAb = ab.toISOString().slice(0, 10)
  await db.batch([
    db
      .prepare(`UPDATE mandanten SET status = 'loeschung_angefordert', loeschen_ab = ? WHERE id = ?`)
      .bind(loeschenAb, id),
    protokollAnweisung(db, betreiber, 'loeschung_angefordert', id, { loeschen_ab: loeschenAb }),
  ])
  return ladeMandant(db, id)
}

/** Vorgemerkte Löschung zurücknehmen – das Team bleibt gesperrt, bis es entsperrt wird */
export async function nimmLoeschungZurueck(
  db: D1Database,
  betreiber: Betreiber,
  id: string
): Promise<BetriebMandant | null> {
  const vorher = await ladeMandant(db, id)
  if (!vorher) return null
  if (vorher.status !== 'loeschung_angefordert') return vorher
  await db.batch([
    db.prepare(`UPDATE mandanten SET status = 'gesperrt', loeschen_ab = NULL WHERE id = ?`).bind(id),
    protokollAnweisung(db, betreiber, 'loeschung_zurueckgenommen', id),
  ])
  return ladeMandant(db, id)
}
