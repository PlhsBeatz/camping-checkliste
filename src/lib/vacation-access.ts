/**
 * Urlaubszugriff für API-Routen unter `withAuth` (#349). Die Regeln stehen in `urlaub-zugriff.ts`.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import {
  resolveUrlaubZugriff,
  URLAUB_NICHT_GEFUNDEN,
  type UrlaubZugriff,
  type ZugriffsKontext,
} from '@/lib/urlaub-zugriff'

export { resolveUrlaubZugriff, URLAUB_NICHT_GEFUNDEN, type UrlaubZugriff, type ZugriffsKontext }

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
