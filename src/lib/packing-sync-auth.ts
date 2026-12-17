/**
 * Zugriffsprüfung für den Packlisten-WebSocket (/api/packing-sync/ws).
 *
 * Der WebSocket wird in worker.ts direkt an das Durable Object weitergeleitet –
 * also vor OpenNext und vor der Next-Middleware. Deshalb prüfen wir hier selbst:
 * gültiges JWT, User existiert noch in D1, Sitzung nicht widerrufen
 * (token_version), Mitgliedschaft im aktiven Team (#402), Zugriff auf den Urlaub
 * (`resolveUrlaubZugriff`, #349).
 * Läuft beim Verbindungsaufbau: max. 2 D1-Abfragen. Bestehende Verbindungen prüft das Durable
 * Object vor dem Senden erneut (`gueltigeSocketTeilnehmer`, gedrosselt) – sonst bekäme ein aus dem
 * Team entferntes Mitglied bzw. ein widerrufenes Gerät weiter Packlisten-Änderungen (#405).
 */

import type { D1Database } from '@cloudflare/workers-types'
import { getTokenFromRequest, verifyTokenWithSecret } from './auth'
import { resolveUrlaubZugriff } from './urlaub-zugriff'
import { userTokenVersion } from '@/lib/db/token-version'
import { getBenutzerMitMitgliedschaft } from '@/lib/db/mitgliedschaften'

/** Wer hinter einer Verbindung steht – das Durable Object merkt es sich je WebSocket */
export interface PackingSyncTeilnehmer {
  userId: string
  mandantId: string
  tokenVersion: number
}

/** Interner Header Worker → Durable Object; der Worker überschreibt ihn immer (nicht vom Client fälschbar) */
export const PACKING_SYNC_TEILNEHMER_HEADER = 'x-packing-sync-teilnehmer'

export type PackingSyncAuthResult =
  | { ok: true; teilnehmer: PackingSyncTeilnehmer }
  | { ok: false; status: 401 | 403 | 404 | 500; message: string }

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

  // Rolle und Mitreisender aus der Mitgliedschaft im aktiven Team (D1), nicht aus dem JWT
  const user = await getBenutzerMitMitgliedschaft(db, payload.sub, payload.mid)
  if (!user || userTokenVersion(user) !== payload.tv) {
    return { ok: false, status: 401, message: 'Unauthorized' }
  }
  const mitglied = user.mitgliedschaft
  if (!mitglied || mitglied.mandant.status !== 'aktiv') {
    return { ok: false, status: 403, message: 'Forbidden' }
  }

  // Gleiche Regel wie in den API-Routen; fremde und unbekannte Urlaube einheitlich 404
  const zugriff = await resolveUrlaubZugriff(
    db,
    { role: mitglied.rolle, mitreisenderId: mitglied.mitreisenderId, mandantId: mitglied.mandantId },
    vacationId
  )
  if (!zugriff) return { ok: false, status: 404, message: 'Not Found' }
  return {
    ok: true,
    teilnehmer: { userId: user.id, mandantId: mitglied.mandantId, tokenVersion: userTokenVersion(user) },
  }
}

/** Teilnehmer aus dem internen Header lesen (im Durable Object) */
export function parseTeilnehmer(wert: string | null): PackingSyncTeilnehmer | null {
  if (!wert) return null
  try {
    const t = JSON.parse(wert) as Partial<PackingSyncTeilnehmer>
    if (typeof t.userId === 'string' && typeof t.mandantId === 'string' && typeof t.tokenVersion === 'number') {
      return { userId: t.userId, mandantId: t.mandantId, tokenVersion: t.tokenVersion }
    }
  } catch {
    /* ungültig */
  }
  return null
}

function teilnehmerSchluessel(t: PackingSyncTeilnehmer): string {
  return `${t.userId}|${t.mandantId}|${t.tokenVersion}`
}

/**
 * Welche Teilnehmer dürfen weiter Nachrichten bekommen? Noch Mitglied des Teams, Team aktiv,
 * Sitzung nicht widerrufen (token_version). Eine D1-Abfrage für alle Verbindungen eines Urlaubs.
 * Gibt eine Prüffunktion je Teilnehmer zurück.
 */
export async function gueltigeSocketTeilnehmer(
  db: D1Database,
  teilnehmer: PackingSyncTeilnehmer[]
): Promise<(t: PackingSyncTeilnehmer) => boolean> {
  const userIds = [...new Set(teilnehmer.map((t) => t.userId))]
  if (userIds.length === 0) return () => true
  const { results } = await db
    .prepare(
      `SELECT u.id AS user_id, u.token_version, mm.mandant_id
       FROM users u
       JOIN mandant_mitglieder mm ON mm.user_id = u.id
       JOIN mandanten m ON m.id = mm.mandant_id AND m.status = 'aktiv'
       WHERE u.id IN (${userIds.map(() => '?').join(', ')})`
    )
    .bind(...userIds)
    .all<{ user_id: string; token_version: number | null; mandant_id: string }>()
  const gueltig = new Set(
    results.map((r) =>
      teilnehmerSchluessel({ userId: r.user_id, mandantId: r.mandant_id, tokenVersion: userTokenVersion(r) })
    )
  )
  return (t) => gueltig.has(teilnehmerSchluessel(t))
}
