/**
 * Originaldateien gelöschter Buchungsmails aus R2 entfernen (#201). Die Mail-Zeilen verschwinden mit dem
 * Aufenthalt per `ON DELETE CASCADE`, die `.eml` bliebe sonst liegen.
 *
 * Ablauf: Schlüssel vor dem Löschen merken, danach nur die entfernen, auf die keine Mail mehr zeigt.
 * Fehler werden geloggt und nie an den Nutzer gereicht – der Aufenthalt ist da schon gelöscht.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { logger } from '@/lib/logger'
import { teamR2Key, type TeamBucket } from '@/lib/r2-team'

/** R2-Schlüssel aller Mails an den Aufenthalten eines Urlaubs (Altbestand: Schlüssel steht am Import) */
export async function mailOriginaleDesUrlaubs(db: D1Database, mandantId: string, urlaubId: string): Promise<string[]> {
  try {
    const { results } = await db
      .prepare(
        `SELECT DISTINCT COALESCE(NULLIF(e.r2_object_key, ''), p.r2_object_key) AS k
         FROM urlaub_campingplaetze uc
         JOIN urlaub_campingplatz_emails e ON e.stay_id = uc.id AND e.mandant_id = uc.mandant_id
         LEFT JOIN booking_import_pending p ON p.id = e.import_pending_id AND p.mandant_id = e.mandant_id
         WHERE uc.urlaub_id = ? AND uc.mandant_id = ?`
      )
      .bind(urlaubId, mandantId)
      .all<{ k: string | null }>()
    // Nur Mail-Dateien des Teams – ein präparierter Import darf hierüber keine Fotos löschen
    const praefix = teamR2Key(mandantId, 'booking-eml/')
    return (results ?? []).flatMap(({ k }) => (k?.startsWith(praefix) ? [k] : []))
  } catch (error) {
    logger.error('Originale der Buchungsmails nicht ermittelt', error, { mandantId, urlaubId })
    return []
  }
}

/** Nach dem Löschen aufrufen: entfernt die gemerkten Dateien, soweit keine Mail und kein offener Import sie noch braucht */
export async function entferneVerwaisteMailOriginale(
  db: D1Database,
  ladeBucket: () => Promise<TeamBucket | null>,
  mandantId: string,
  schluessel: string[]
): Promise<void> {
  if (schluessel.length === 0) return
  try {
    const { results } = await db
      .prepare(
        `SELECT COALESCE(NULLIF(e.r2_object_key, ''), p.r2_object_key) AS k
         FROM urlaub_campingplatz_emails e
         LEFT JOIN booking_import_pending p ON p.id = e.import_pending_id AND p.mandant_id = e.mandant_id
         WHERE e.mandant_id = ?1 AND k IN (SELECT value FROM json_each(?2))
         UNION
         SELECT r2_object_key FROM booking_import_pending
         WHERE mandant_id = ?1 AND status = 'pending' AND r2_object_key IN (SELECT value FROM json_each(?2))`
      )
      .bind(mandantId, JSON.stringify(schluessel))
      .all<{ k: string }>()
    const gebraucht = new Set((results ?? []).map((r) => r.k))
    const verwaist = schluessel.filter((k) => !gebraucht.has(k))
    if (verwaist.length === 0) return

    const bucket = await ladeBucket()
    if (!bucket) return
    await bucket.delete(verwaist)
    // Verweis am erledigten Import erst nach dem Löschen lösen – sonst wäre die Datei bei einem Fehler unauffindbar
    await db
      .prepare(
        `UPDATE booking_import_pending SET r2_object_key = NULL, updated_at = datetime('now')
         WHERE mandant_id = ?1 AND r2_object_key IN (SELECT value FROM json_each(?2))`
      )
      .bind(mandantId, JSON.stringify(verwaist))
      .run()
  } catch (error) {
    logger.error('Originale gelöschter Buchungsmails nicht entfernt', error, { mandantId, anzahl: schluessel.length })
  }
}
