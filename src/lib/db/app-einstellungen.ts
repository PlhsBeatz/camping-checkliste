/**
 * App-weite Einstellungen als Schlüssel/Wert (#353). Werte werden als JSON gespeichert.
 * Bewusst ohne weitere Imports – wird auch im schlanken E-Mail-Handler des Workers genutzt.
 */

import type { D1Database } from '@cloudflare/workers-types'

export const APP_EINSTELLUNG = {
  /** Erlaubte Absender des Buchungsmail-Imports (Adressen oder `@domain`) */
  buchungsmailErlaubteAbsender: 'buchungsmail.erlaubte_absender',
} as const

export type AppEinstellungSchluessel = (typeof APP_EINSTELLUNG)[keyof typeof APP_EINSTELLUNG]

export async function getAppEinstellung<T>(db: D1Database, schluessel: AppEinstellungSchluessel): Promise<T | null> {
  const row = await db
    .prepare('SELECT wert FROM app_einstellungen WHERE schluessel = ?')
    .bind(schluessel)
    .first<{ wert: string }>()
  if (!row) return null
  try {
    return JSON.parse(row.wert) as T
  } catch {
    return null
  }
}

export async function setAppEinstellung(
  db: D1Database,
  schluessel: AppEinstellungSchluessel,
  wert: unknown
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO app_einstellungen (schluessel, wert) VALUES (?, ?)
       ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert, updated_at = datetime('now')`
    )
    .bind(schluessel, JSON.stringify(wert))
    .run()
}
