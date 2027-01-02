/**
 * Einstellungen je Team als Schlüssel/Wert (#353, #403). Werte werden als JSON gespeichert.
 * Bewusst ohne weitere Imports – wird auch im schlanken E-Mail-Handler des Workers genutzt.
 */

import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'

export const APP_EINSTELLUNG = {
  /** Erlaubte Absender des Buchungsmail-Imports (Adressen oder `@domain`) */
  buchungsmailErlaubteAbsender: 'buchungsmail.erlaubte_absender',
  /** Zähler verworfener Buchungsmails: `{ anzahl, zuletztAm, zuletztDomain }` */
  buchungsmailVerworfen: 'buchungsmail.verworfen',
  /** Stand des Einrichtungsassistenten (siehe `db/einrichtung.ts`) */
  onboardingStand: 'onboarding.stand',
  /** Ausgeblendete Wartungs-Vorschläge: Liste aus `vorschlagSchluessel` */
  wartungVorschlaegeAusgeblendet: 'wartung.vorschlaege_ausgeblendet',
} as const

export type AppEinstellungSchluessel = (typeof APP_EINSTELLUNG)[keyof typeof APP_EINSTELLUNG]

export function parseEinstellungWert<T>(wert: string): T | null {
  try {
    return JSON.parse(wert) as T
  } catch {
    return null
  }
}

export async function getAppEinstellung<T>(
  db: D1Database,
  mandantId: string,
  schluessel: AppEinstellungSchluessel
): Promise<T | null> {
  const row = await db
    .prepare('SELECT wert FROM app_einstellungen WHERE mandant_id = ? AND schluessel = ?')
    .bind(mandantId, schluessel)
    .first<{ wert: string }>()
  return row ? parseEinstellungWert<T>(row.wert) : null
}

/** Schreiben als einzelne Anweisung – für Batches mit weiteren Änderungen */
export function appEinstellungAnweisung(
  db: D1Database,
  mandantId: string,
  schluessel: AppEinstellungSchluessel,
  wert: unknown
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO app_einstellungen (mandant_id, schluessel, wert) VALUES (?, ?, ?)
       ON CONFLICT (mandant_id, schluessel) DO UPDATE SET wert = excluded.wert, updated_at = datetime('now')`
    )
    .bind(mandantId, schluessel, JSON.stringify(wert))
}

export async function setAppEinstellung(
  db: D1Database,
  mandantId: string,
  schluessel: AppEinstellungSchluessel,
  wert: unknown
): Promise<void> {
  await appEinstellungAnweisung(db, mandantId, schluessel, wert).run()
}

export async function deleteAppEinstellung(
  db: D1Database,
  mandantId: string,
  schluessel: AppEinstellungSchluessel
): Promise<void> {
  await db
    .prepare('DELETE FROM app_einstellungen WHERE mandant_id = ? AND schluessel = ?')
    .bind(mandantId, schluessel)
    .run()
}
