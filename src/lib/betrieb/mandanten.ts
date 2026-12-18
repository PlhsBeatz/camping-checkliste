/**
 * Mandantenverwaltung des Betreibers (#410). Nur Stammdaten der Teams (Name, Status, Lizenz,
 * Mitgliederzahl) – nie Inhalte eines Teams. Kann später in einen eigenen Worker umziehen.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { protokollAnweisung, type Betreiber } from './protokoll'

export type MandantStatus = 'aktiv' | 'gesperrt' | 'loeschung_angefordert'

export interface BetriebMandant {
  id: string
  name: string
  status: MandantStatus
  zeitzone: string
  lizenz: string | null
  lizenz_bis: string | null
  erstellt_am: string
  mitglieder: number
}

export async function listeMandanten(db: D1Database): Promise<BetriebMandant[]> {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.name, m.status, m.zeitzone, m.lizenz, m.lizenz_bis, m.erstellt_am,
              (SELECT COUNT(*) FROM mandant_mitglieder mm WHERE mm.mandant_id = m.id) AS mitglieder
       FROM mandanten m
       ORDER BY m.name COLLATE NOCASE, m.id`
    )
    .all<BetriebMandant>()
  return results ?? []
}

export async function ladeMandant(db: D1Database, id: string): Promise<BetriebMandant | null> {
  return (await listeMandanten(db)).find((m) => m.id === id) ?? null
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
