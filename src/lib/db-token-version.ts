/**
 * Sitzungs-Widerruf über users.token_version (Migration 0079).
 */

import type { D1Database } from '@cloudflare/workers-types'

/** Aktuelle Version aus einer users-Zeile (vor Migration 0079: Spalte fehlt → 0) */
export function userTokenVersion(user: { token_version?: number | null }): number {
  return user.token_version ?? 0
}

/**
 * Version hochzählen → alle bisher ausgestellten Tokens des Users werden ungültig.
 * Gibt die neue Version zurück (für ein frisches Cookie auf dem eigenen Gerät).
 */
export async function bumpTokenVersion(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ? RETURNING token_version')
    .bind(userId)
    .first<{ token_version: number }>()
  if (!row) throw new Error(`token_version: User ${userId} nicht gefunden`)
  return row.token_version
}
