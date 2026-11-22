/**
 * Zugriffsprüfung für den Packlisten-WebSocket (/api/packing-sync/ws).
 *
 * Der WebSocket wird in worker.ts direkt an das Durable Object weitergeleitet –
 * also vor OpenNext und vor der Next-Middleware. Deshalb prüfen wir hier selbst:
 * gültiges JWT, User existiert noch in D1, Sitzung nicht widerrufen
 * (token_version), Zugriff auf den Urlaub.
 * Läuft nur beim Verbindungsaufbau (nicht pro Nachricht): max. 2 D1-Abfragen.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { getTokenFromRequest, verifyTokenWithSecret } from './auth'
import { canAccessVacation, type UserContext } from './permissions'
import type { UserRole } from './user-roles'
import { userTokenVersion } from '@/lib/db/token-version'

export type PackingSyncAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 403 | 500; message: string }

export async function authorizePackingSyncSocket(
  request: Request,
  db: D1Database | undefined,
  jwtSecret: string | undefined,
  vacationId: string
): Promise<PackingSyncAuthResult> {
  if (!db || !jwtSecret || jwtSecret.length < 32) {
    console.error('PackingSync-Auth: DB-Binding oder JWT_SECRET fehlt')
    return { ok: false, status: 500, message: 'Server misconfigured' }
  }

  const token = getTokenFromRequest(request)
  if (!token) return { ok: false, status: 401, message: 'Unauthorized' }

  const payload = await verifyTokenWithSecret(token, new TextEncoder().encode(jwtSecret))
  if (!payload?.sub) return { ok: false, status: 401, message: 'Unauthorized' }

  // Rolle und Mitreisenden-Zuordnung aus der DB, nicht aus dem JWT.
  // SELECT *: funktioniert auch vor Migration 0079 (token_version fehlt → 0)
  const user = await db
    .prepare('SELECT * FROM users WHERE id = ?')
    .bind(payload.sub)
    .first<{
      id: string
      email: string
      role: UserRole
      mitreisender_id: string | null
      token_version?: number | null
    }>()
  if (!user || userTokenVersion(user) !== payload.tv) {
    return { ok: false, status: 401, message: 'Unauthorized' }
  }

  // Nur die Mitgliedschaft des eigenen Mitreisenden abfragen statt aller Mitreisenden
  let memberIds: string[] = []
  if (user.mitreisender_id) {
    const member = await db
      .prepare('SELECT 1 AS ok FROM urlaub_mitreisende WHERE urlaub_id = ? AND mitreisender_id = ?')
      .bind(vacationId, user.mitreisender_id)
      .first<{ ok: number }>()
    if (member) memberIds = [user.mitreisender_id]
  }

  // canAccessVacation nutzt nur role + mitreisenderId – gleiche Regel wie in den API-Routen
  const ctx: UserContext = {
    userId: user.id,
    email: user.email,
    role: user.role,
    mitreisenderId: user.mitreisender_id,
    personentyp: null,
    gruppeId: null,
    permissions: [],
  }
  if (!canAccessVacation(ctx, memberIds)) {
    return { ok: false, status: 403, message: 'Forbidden' }
  }
  return { ok: true }
}
