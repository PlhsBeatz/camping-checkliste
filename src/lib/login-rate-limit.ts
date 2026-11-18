/**
 * Rate-Limit für /api/auth/login (Schutz gegen Passwort-Raten).
 *
 * Zählt Fehlversuche je E-Mail und je IP in einem festen Zeitfenster und sperrt
 * den Schlüssel danach temporär. Die Prüfung läuft VOR verifyPassword – PBKDF2 ist
 * im Worker teuer, gesperrte Versuche kosten so keine CPU-Zeit.
 * D1-Last: 1 Abfrage zum Prüfen, 1 Batch nach dem Ergebnis.
 */

import type { D1Database } from '@cloudflare/workers-types'

const WINDOW_SEC = 15 * 60
const LOCK_SEC = 15 * 60
/** Fehlversuche je Konto innerhalb des Fensters bis zur Sperre */
const MAX_FAILS_PER_EMAIL = 5
/** Großzügiger: Familien teilen sich oft eine IP (Router, Campingplatz-WLAN) */
const MAX_FAILS_PER_IP = 20
/** Einträge ohne Aktivität so lange aufheben, danach beim nächsten erfolgreichen Login löschen */
const CLEANUP_AFTER_SEC = 24 * 60 * 60

export interface LoginRateLimitKeys {
  emailKey: string
  ipKey: string | null
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** Schlüssel aus normalisierter E-Mail und Client-IP (Cloudflare-Header) */
export async function getLoginRateLimitKeys(
  request: Request,
  normalizedEmail: string
): Promise<LoginRateLimitKeys> {
  const ip = request.headers.get('cf-connecting-ip')?.trim()
  return {
    emailKey: `email:${normalizedEmail}`,
    ipKey: ip ? `ip:${await sha256Hex(ip)}` : null,
  }
}

function keyList(keys: LoginRateLimitKeys): string[] {
  return keys.ipKey ? [keys.emailKey, keys.ipKey] : [keys.emailKey]
}

/** Restdauer der Sperre in Sekunden, oder 0 wenn nicht gesperrt */
export async function getLoginLockSeconds(
  db: D1Database,
  keys: LoginRateLimitKeys,
  nowSec: number
): Promise<number> {
  const list = keyList(keys)
  const placeholders = list.map(() => '?').join(', ')
  const row = await db
    .prepare(`SELECT MAX(locked_until) AS locked_until FROM login_attempts WHERE key IN (${placeholders})`)
    .bind(...list)
    .first<{ locked_until: number | null }>()
  const lockedUntil = row?.locked_until ?? 0
  return lockedUntil > nowSec ? lockedUntil - nowSec : 0
}

/**
 * Fehlversuch zählen. Liegt der Fensterbeginn zu weit zurück, startet ein neues Fenster.
 * In SQLite sehen alle SET-Ausdrücke die alten Spaltenwerte.
 */
export async function recordLoginFailure(
  db: D1Database,
  keys: LoginRateLimitKeys,
  nowSec: number
): Promise<void> {
  const windowExpired = nowSec - WINDOW_SEC
  const sql = `
    INSERT INTO login_attempts (key, fail_count, window_start, locked_until)
    VALUES (?1, 1, ?2, 0)
    ON CONFLICT(key) DO UPDATE SET
      fail_count = CASE WHEN window_start <= ?3 THEN 1 ELSE fail_count + 1 END,
      window_start = CASE WHEN window_start <= ?3 THEN ?2 ELSE window_start END,
      locked_until = CASE
        WHEN (CASE WHEN window_start <= ?3 THEN 1 ELSE fail_count + 1 END) >= ?4 THEN ?5
        ELSE locked_until
      END`
  const statements = [
    db.prepare(sql).bind(keys.emailKey, nowSec, windowExpired, MAX_FAILS_PER_EMAIL, nowSec + LOCK_SEC),
  ]
  if (keys.ipKey) {
    statements.push(
      db.prepare(sql).bind(keys.ipKey, nowSec, windowExpired, MAX_FAILS_PER_IP, nowSec + LOCK_SEC)
    )
  }
  await db.batch(statements)
}

/**
 * Erfolgreicher Login: Zähler des Kontos zurücksetzen (IP-Zähler bleibt – sonst könnte
 * ein Angreifer mit eigenem Konto den IP-Zähler leeren) und alte Einträge aufräumen.
 */
export async function recordLoginSuccess(
  db: D1Database,
  keys: LoginRateLimitKeys,
  nowSec: number
): Promise<void> {
  const staleBefore = nowSec - CLEANUP_AFTER_SEC
  await db.batch([
    db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(keys.emailKey),
    db
      .prepare('DELETE FROM login_attempts WHERE window_start < ? AND locked_until < ?')
      .bind(staleBefore, nowSec),
  ])
}

/** Für die Fehlermeldung: auf volle Minuten aufrunden */
export function formatLockMinutes(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 60))
}
