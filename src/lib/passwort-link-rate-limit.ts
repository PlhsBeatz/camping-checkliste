/**
 * Begrenzung für „Passwort vergessen“ (#535), Tabelle `login_attempts` wie beim Login.
 *
 * Gezählt wird jede Anforderung, auch für unbekannte Adressen – sonst verriete die Bremse, ob es ein
 * Konto gibt. Zählen und Prüfen in einem Schritt, damit parallele Anfragen die Grenze nicht umgehen.
 * Aufgeräumt werden die Einträge beim nächsten erfolgreichen Login (`recordLoginSuccess`).
 */
import type { D1Database } from '@cloudflare/workers-types'
import { getLoginRateLimitKeys } from '@/lib/login-rate-limit'

const FENSTER_SEK = 60 * 60
export const MAX_JE_EMAIL = 3
/** Großzügiger: Familien teilen sich oft eine IP */
export const MAX_JE_IP = 10

/** Anforderung zählen; Wartezeit in Sekunden, `0` = erlaubt */
export async function zaehlePasswortAnforderung(
  db: D1Database,
  request: Request,
  email: string,
  nowSec: number
): Promise<number> {
  const keys = await getLoginRateLimitKeys(request, email)
  const grenzen = [
    ...(keys.ipKey ? [{ key: `reset-${keys.ipKey}`, max: MAX_JE_IP }] : []),
    { key: `reset-${keys.emailKey}`, max: MAX_JE_EMAIL },
  ]
  // Nacheinander: Eine gebremste IP soll nicht noch das Kontingent fremder Adressen verbrauchen
  for (const { key, max } of grenzen) {
    const row = await db
      .prepare(
        `INSERT INTO login_attempts (key, fail_count, window_start, locked_until) VALUES (?1, 1, ?2, 0)
         ON CONFLICT(key) DO UPDATE SET
           fail_count = CASE WHEN window_start <= ?3 THEN 1 ELSE fail_count + 1 END,
           window_start = CASE WHEN window_start <= ?3 THEN ?2 ELSE window_start END
         RETURNING fail_count, window_start`
      )
      .bind(key, nowSec, nowSec - FENSTER_SEK)
      .first<{ fail_count: number; window_start: number }>()
    if (row && row.fail_count > max) return Math.max(1, row.window_start + FENSTER_SEK - nowSec)
  }
  return 0
}
