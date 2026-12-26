/**
 * Protokoll der Betreiber-Aktionen (#410). Jede schreibende Route unter `/api/betrieb/**` trägt hier ein.
 */
import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'

export const BETRIEB_AKTIONEN = [
  'mandant_angelegt',
  'mandant_umbenannt',
  'mandant_gesperrt',
  'mandant_entsperrt',
  'lizenz_gesetzt',
  'inhaber_eingeladen',
  'loeschung_angefordert',
  'loeschung_zurueckgenommen',
  'mandant_geloescht',
  'module_geaendert',
  'passwort_link_erstellt',
] as const
export type BetriebAktion = (typeof BETRIEB_AKTIONEN)[number]

export interface Betreiber {
  userId: string
  email: string
}

export interface ProtokollEintrag {
  id: string
  zeit: string
  user_email: string | null
  aktion: BetriebAktion
  mandant_id: string | null
  mandant_name: string | null
  details: Record<string, unknown> | null
}

/** Anweisung zum Eintragen – für `db.batch` zusammen mit der eigentlichen Änderung */
export function protokollAnweisung(
  db: D1Database,
  /** `null`: Aktion des Systems (z. B. endgültiges Löschen im Tageslauf) */
  betreiber: Betreiber | null,
  aktion: BetriebAktion,
  mandantId: string | null,
  details?: Record<string, unknown>
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO betrieb_protokoll (id, user_id, user_email, aktion, mandant_id, details) VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      betreiber?.userId ?? null,
      betreiber?.email ?? null,
      aktion,
      mandantId,
      details ? JSON.stringify(details) : null
    )
}

export async function ladeProtokoll(db: D1Database, limit = 200): Promise<ProtokollEintrag[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.zeit, p.user_email, p.aktion, p.mandant_id, m.name AS mandant_name, p.details
       FROM betrieb_protokoll p
       LEFT JOIN mandanten m ON m.id = p.mandant_id
       ORDER BY p.zeit DESC, p.rowid DESC
       LIMIT ?`
    )
    .bind(limit)
    .all<Omit<ProtokollEintrag, 'details'> & { details: string | null }>()
  return (results ?? []).map((r) => {
    let details: Record<string, unknown> | null = null
    try {
      details = r.details ? (JSON.parse(r.details) as Record<string, unknown>) : null
    } catch {
      details = null
    }
    return { ...r, details }
  })
}
