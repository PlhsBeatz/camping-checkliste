/**
 * Urlaubszugriff für API-Routen unter `withAuth` (#349). Die Regeln stehen in `urlaub-zugriff.ts`.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import { canAccessTeamBereich, canSeeAllVacations } from '@/lib/faehigkeiten'

import {
  resolveUrlaubZugriff,
  URLAUB_NICHT_GEFUNDEN,
  type UrlaubZugriff,
  type ZugriffsKontext,
} from '@/lib/urlaub-zugriff'

export { resolveUrlaubZugriff, URLAUB_NICHT_GEFUNDEN, type UrlaubZugriff, type ZugriffsKontext }

/**
 * Welche Urlaube des Teams in Listen erscheinen: `alle` (Admin/Inhaber), die mit Teilnahme des
 * eigenen Mitreisenden, oder keine (ohne verknüpften Mitreisenden – vorher sah man dann alle).
 */
export function sichtbareUrlaube(
  ctx: Pick<ZugriffsKontext, 'role' | 'mitreisenderId'>
): { alle: true } | { mitreisenderId: string } | null {
  if (canSeeAllVacations(ctx)) return { alle: true }
  return ctx.mitreisenderId ? { mitreisenderId: ctx.mitreisenderId } : null
}

/**
 * Mitreisende eines Urlaubs für die Antwort: Gäste (#406) sehen von den Personen des Gastgebers
 * Name, Haushalt und Packdaten, aber keine Konto-E-Mail, Rolle oder Körpergewicht.
 */
export function mitreisendeFuerAntwort<T extends { user_email?: string | null; user_role?: unknown; koerpergewicht?: number | null }>(
  ctx: Pick<ZugriffsKontext, 'role'>,
  mitreisende: T[]
): T[] {
  if (canAccessTeamBereich(ctx)) return mitreisende
  return mitreisende.map((m) => ({ ...m, user_email: null, user_role: null, koerpergewicht: null }))
}

/** Wie `resolveUrlaubZugriff`, wirft aber `ApiError(404)` – für Routen unter `withAuth`. */
export async function requireUrlaubZugriff(
  db: D1Database,
  ctx: ZugriffsKontext,
  urlaubId: string
): Promise<UrlaubZugriff> {
  const zugriff = await resolveUrlaubZugriff(db, ctx, urlaubId)
  if (!zugriff) throw new ApiError(404, 'not_found', URLAUB_NICHT_GEFUNDEN)
  return zugriff
}
