/**
 * Zugriffsprüfung auf einen Urlaub für API-Routen unter `withAuth`.
 *
 * Bündelt das bisher in jeder Packlisten-Route wiederholte Muster
 * „Mitreisende laden → canAccessVacation → 403“. Mit #349 (`resolveUrlaubZugriff`)
 * wird nur diese Stelle ersetzt.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import type { Mitreisender } from '@/lib/db/types'
import { canAccessVacation, type UserContext } from '@/lib/permissions'

/**
 * Wirft `ApiError(403)`, wenn der Nutzer den Urlaub nicht sehen darf.
 * Gibt die Mitreisenden des Urlaubs zurück (Namen/Gruppen braucht manche Route ohnehin).
 */
export async function requireVacationAccess(
  db: D1Database,
  userContext: UserContext,
  vacationId: string
): Promise<Mitreisender[]> {
  const mitreisende = await getMitreisendeForVacation(db, vacationId)
  if (!canAccessVacation(userContext, mitreisende.map((m) => m.id))) {
    throw new ApiError(403, 'Keine Berechtigung')
  }
  return mitreisende
}
