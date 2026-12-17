/**
 * Urlaubsbezogene Pushes nur an Mitglieder mit Zugriff auf den Urlaub (#408) – dieselbe Regel wie
 * `sichtbareUrlaube`/`resolveUrlaubZugriff`: Admin/Inhaber sehen alle Urlaube des Teams, andere nur
 * Urlaube, an denen ihr verknüpfter Mitreisender teilnimmt. Eine Abfrage für alle Kandidaten.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { canSeeAllVacations } from '@/lib/faehigkeiten'
import { normalizeUserRole } from '@/lib/mandanten/legacy-rollen'

export async function empfaengerMitUrlaubszugriff(
  db: D1Database,
  mandantId: string,
  urlaubId: string,
  userIds: string[]
): Promise<string[]> {
  if (userIds.length === 0) return []
  const { results } = await db
    .prepare(
      `SELECT mm.user_id, mm.rolle,
              EXISTS (
                SELECT 1 FROM urlaub_mitreisende um
                WHERE um.urlaub_id = ?2 AND um.mandant_id = mm.mandant_id
                  AND mm.mitreisender_id IS NOT NULL AND um.mitreisender_id = mm.mitreisender_id
              ) AS teilnahme
       FROM mandant_mitglieder mm
       JOIN urlaube u ON u.id = ?2 AND u.mandant_id = mm.mandant_id
       WHERE mm.mandant_id = ?1 AND mm.user_id IN (SELECT value FROM json_each(?3))`
    )
    .bind(mandantId, urlaubId, JSON.stringify(userIds))
    .all<{ user_id: string; rolle: string; teilnahme: number }>()
  const erlaubt = new Set(
    (results ?? [])
      .filter((r) => {
        const role = normalizeUserRole(r.rolle)
        return (role != null && canSeeAllVacations({ role })) || r.teilnahme === 1
      })
      .map((r) => r.user_id)
  )
  return userIds.filter((id) => erlaubt.has(id))
}
