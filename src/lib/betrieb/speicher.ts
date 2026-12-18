/** Speicherbedarf eines Teams in R2 für die Betriebsübersicht (#410) – nur serverseitig */
import type { D1Database, R2Bucket } from '@cloudflare/workers-types'
import { teamR2Praefix } from '@/lib/r2-team'
import { zaehleOffeneR2Umzuege } from '@/lib/r2-umzug'
import { ladeMandant, type BetriebMandant } from './mandanten'

/**
 * Speicher eines Teams in R2 ermitteln (alles unter `m/<team>/`) und am Team ablegen. Dateien mit
 * Altschlüssel (vor dem Umzug, #407) zählen nicht mit – `altschluessel` nennt ihre Zahl.
 */
export async function ermittleSpeicher(
  db: D1Database,
  bucket: R2Bucket,
  id: string
): Promise<{ mandant: BetriebMandant; altschluessel: number } | null> {
  if (!(await ladeMandant(db, id))) return null
  let bytes = 0
  let dateien = 0
  let cursor: string | undefined
  do {
    const liste = await bucket.list({ prefix: teamR2Praefix(id), cursor, limit: 1000 })
    for (const o of liste.objects) {
      bytes += o.size
      dateien += 1
    }
    cursor = liste.truncated ? liste.cursor : undefined
  } while (cursor)
  const altschluessel = await zaehleOffeneR2Umzuege(db, id)
  await db
    .prepare(`UPDATE mandanten SET speicher_bytes = ?, speicher_dateien = ?, speicher_stand = datetime('now') WHERE id = ?`)
    .bind(bytes, dateien, id)
    .run()
  const mandant = await ladeMandant(db, id)
  return mandant ? { mandant, altschluessel } : null
}
