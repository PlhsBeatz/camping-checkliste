/**
 * Einstellungen über alle Teams lesen – nur für Abläufe ohne Team (#403).
 * Einziger Nutzer: der E-Mail-Empfang des Buchungsimports, solange er eine Adresse für alle Teams hat
 * (Token je Team folgt mit dem Buchungsimport-Schritt). Im SQL-Wächter als Ausnahme eingetragen.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { parseEinstellungWert, type AppEinstellungSchluessel } from '@/lib/db/app-einstellungen'

/** Werte aller Teams zu einem Schlüssel */
export async function getAppEinstellungAlleTeams<T>(
  db: D1Database,
  schluessel: AppEinstellungSchluessel
): Promise<T[]> {
  const res = await db
    .prepare('SELECT wert FROM app_einstellungen WHERE schluessel = ?')
    .bind(schluessel)
    .all<{ wert: string }>()
  return (res.results ?? []).map((r) => parseEinstellungWert<T>(r.wert)).filter((w): w is T => w != null)
}
