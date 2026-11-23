/**
 * Nur-Lese-Links für Packlisten (#257). Der Klartext-Token wird nur einmal beim Anlegen
 * zurückgegeben; gespeichert ist ausschließlich sein SHA-256-Hash.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { sha256Hex } from '@/lib/integration-db'

export const SHARE_TOKEN_PREFIX = 'pl_'

export interface PacklisteShareLink {
  id: string
  urlaub_id: string
  token_prefix: string
  name: string | null
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

function randomShareToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  const suffix = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  return `${SHARE_TOKEN_PREFIX}${suffix}`
}

/** Formale Prüfung vor jeder DB-Abfrage (spart D1-Reads bei Müll-URLs). */
export function isPlausibleShareToken(token: string): boolean {
  return /^pl_[A-Za-z0-9_-]{32}$/.test(token)
}

export async function createShareLink(
  db: D1Database,
  urlaubId: string,
  name: string | null,
  createdBy: string
): Promise<{ link: PacklisteShareLink; token: string }> {
  const id = crypto.randomUUID()
  const token = randomShareToken()
  const prefix = token.slice(0, 10)
  const hash = await sha256Hex(token)
  await db
    .prepare(
      `INSERT INTO packliste_share_links (id, urlaub_id, token_hash, token_prefix, name, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(id, urlaubId, hash, prefix, name, createdBy)
    .run()
  return {
    token,
    link: {
      id,
      urlaub_id: urlaubId,
      token_prefix: prefix,
      name,
      created_at: new Date().toISOString(),
      last_used_at: null,
      revoked_at: null,
    },
  }
}

export async function listShareLinks(
  db: D1Database,
  urlaubId: string
): Promise<PacklisteShareLink[]> {
  const res = await db
    .prepare(
      `SELECT id, urlaub_id, token_prefix, name, created_at, last_used_at, revoked_at
       FROM packliste_share_links WHERE urlaub_id = ? ORDER BY created_at DESC`
    )
    .bind(urlaubId)
    .all<PacklisteShareLink>()
  return res.results ?? []
}

export async function revokeShareLink(
  db: D1Database,
  urlaubId: string,
  linkId: string
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE packliste_share_links SET revoked_at = datetime('now')
       WHERE id = ? AND urlaub_id = ? AND revoked_at IS NULL`
    )
    .bind(linkId, urlaubId)
    .run()
  return (res.meta?.changes ?? 0) > 0
}

/** Aktiven Link zum Token finden; aktualisiert `last_used_at` höchstens stündlich. */
export async function findActiveShareLink(
  db: D1Database,
  token: string
): Promise<PacklisteShareLink | null> {
  if (!isPlausibleShareToken(token)) return null
  const hash = await sha256Hex(token)
  const row = await db
    .prepare(
      `SELECT id, urlaub_id, token_prefix, name, created_at, last_used_at, revoked_at
       FROM packliste_share_links WHERE token_hash = ? AND revoked_at IS NULL LIMIT 1`
    )
    .bind(hash)
    .first<PacklisteShareLink>()
  if (!row) return null
  const last = row.last_used_at ? Date.parse(row.last_used_at.replace(' ', 'T') + 'Z') : 0
  if (!last || Date.now() - last > 60 * 60 * 1000) {
    await db
      .prepare(`UPDATE packliste_share_links SET last_used_at = datetime('now') WHERE id = ?`)
      .bind(row.id)
      .run()
  }
  return row
}
