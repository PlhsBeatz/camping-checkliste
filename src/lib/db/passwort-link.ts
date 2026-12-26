/**
 * Link zum Zurücksetzen des Passworts (#535): `users.password_reset_token` hält nur den SHA-256-Hash,
 * das Token selbst kennt allein der Empfänger. Je Konto gibt es höchstens einen gültigen Link.
 */
import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { sha256Hex } from '@/lib/integration-db'

const LINK_GUELTIG = '+1 hour'

/** 256 Bit Zufall – nicht erratbar, ein einfacher Hash genügt zum Speichern */
export function neuesPasswortToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Anweisung zum Hinterlegen; ersetzt einen früheren Link des Kontos */
export async function passwortTokenAnweisung(db: D1Database, userId: string, token: string): Promise<D1PreparedStatement> {
  return db
    .prepare(`UPDATE users SET password_reset_token = ?, password_reset_expires = datetime('now', '${LINK_GUELTIG}') WHERE id = ?`)
    .bind(await sha256Hex(token), userId)
}

/** Konto für „Passwort vergessen“; gelöschte Konten bekommen keinen Link */
export async function kontoFuerPasswortLink(db: D1Database, email: string): Promise<{ id: string; email: string } | null> {
  return db
    .prepare('SELECT id, email FROM users WHERE email = ? AND geloescht_am IS NULL')
    .bind(email)
    .first<{ id: string; email: string }>()
}

export async function istPasswortTokenGueltig(db: D1Database, token: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM users
       WHERE password_reset_token = ? AND password_reset_expires > datetime('now') AND geloescht_am IS NULL`
    )
    .bind(await sha256Hex(token))
    .first<{ ok: number }>()
  return row !== null
}

/**
 * Passwort setzen und Token verbrauchen – in einer Anweisung, damit zwei gleichzeitige Anfragen den
 * Link nicht beide einlösen. Beendet alle Sitzungen (`token_version`) und hebt eine Anmeldesperre
 * wegen Fehlversuchen auf. `false`: Link unbekannt, abgelaufen oder schon benutzt.
 */
export async function loesePasswortTokenEin(db: D1Database, token: string, passwordHash: string): Promise<boolean> {
  const row = await db
    .prepare(
      `UPDATE users SET password_hash = ?, password_reset_token = NULL, password_reset_expires = NULL,
         must_change_password = 0, token_version = token_version + 1, updated_at = datetime('now')
       WHERE password_reset_token = ? AND password_reset_expires > datetime('now') AND geloescht_am IS NULL
       RETURNING email`
    )
    .bind(passwordHash, await sha256Hex(token))
    .first<{ email: string }>()
  if (!row) return false
  await db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(`email:${row.email}`).run()
  return true
}
