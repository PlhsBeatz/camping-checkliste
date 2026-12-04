/**
 * Zugriffsprüfung für den Packlisten-WebSocket (/api/packing-sync/ws).
 *
 * Der WebSocket wird in worker.ts direkt an das Durable Object weitergeleitet –
 * also vor OpenNext und vor der Next-Middleware. Deshalb prüfen wir hier selbst:
 * gültiges JWT, User existiert noch in D1, Sitzung nicht widerrufen
 * (token_version), Zugriff auf den Urlaub (`resolveUrlaubZugriff`, #349).
 * Läuft nur beim Verbindungsaufbau (nicht pro Nachricht): max. 2 D1-Abfragen.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { getTokenFromRequest, verifyTokenWithSecret } from './auth'
import { resolveUrlaubZugriff } from './urlaub-zugriff'
import type { UserRole } from './user-roles'
import { userTokenVersion } from '@/lib/db/token-version'

export type PackingSyncAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 404 | 500; message: string }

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

  // Gleiche Regel wie in den API-Routen; fremde und unbekannte Urlaube einheitlich 404
  const zugriff = await resolveUrlaubZugriff(
    db,
    { role: user.role, mitreisenderId: user.mitreisender_id },
    vacationId
  )
  if (!zugriff) return { ok: false, status: 404, message: 'Not Found' }
  return { ok: true }
}
