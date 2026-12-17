/**
 * Zentrale Zugriffsprüfung auf einen Urlaub (#349).
 *
 * Alle Routen mit Urlaubsbezug, die Packlisten-Synchronisation (Durable Object) und
 * Push-Auslöser fragen hier – keine eigenen Mitgliedschaftsprüfungen mehr. In 2.0.0 kommen
 * Gäste aus anderen Mandanten dazu; dann ändert sich nur diese Datei.
 *
 * Bewusst ohne Next-/API-Abhängigkeiten: wird auch in `worker.ts` (Packlisten-WebSocket,
 * vor OpenNext) genutzt. Für Routen unter `withAuth`: `requireUrlaubZugriff` aus `vacation-access.ts`.
 *
 * Regeln heute (immer nur Urlaube des aktiven Teams = Eigentümer-Team des Urlaubs, #402/#403):
 * - Admin/Inhaber: jeder Urlaub des Teams, alle Rechte
 * - Mitglied oder Gast (#406) mit verknüpftem Mitreisenden, der am Urlaub teilnimmt: lesen und packen
 *   (die Teilnahme zählt nur im Team des Urlaubs; Gäste sind Mitglied im Team des Gastgebers)
 * - sonst kein Zugriff – fremde und unbekannte Urlaube sind nicht unterscheidbar (404)
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { Vacation } from '@/lib/db/types'
import type { UserContext } from '@/lib/permissions'
import { canEditVacations, canPackForAll, canSeeAllVacations, zugriffUeberTeilnahme } from '@/lib/faehigkeiten'

export interface UrlaubZugriff {
  urlaub: Vacation
  /** Urlaub, Packliste, Pack-Status sehen */
  lesen: true
  /** Packliste abhaken und ändern */
  packen: boolean
  /** Urlaub selbst bearbeiten (Daten, Stationen, Mitreisende) */
  bearbeiten: boolean
}

/** Nur die Felder, die die Prüfung braucht – so passt auch der schlanke Kontext des Durable Objects */
export type ZugriffsKontext = Pick<UserContext, 'role' | 'mitreisenderId' | 'mandantId'>

export const URLAUB_NICHT_GEFUNDEN = 'Urlaub nicht gefunden'

/**
 * Lädt den Urlaub samt Mitgliedschaft des eigenen Mitreisenden in einer D1-Abfrage.
 * `null`, wenn der Urlaub fehlt oder der Benutzer ihn nicht sehen darf.
 */
export async function resolveUrlaubZugriff(
  db: D1Database,
  ctx: ZugriffsKontext,
  urlaubId: string
): Promise<UrlaubZugriff | null> {
  if (!urlaubId) return null
  const row = await db
    .prepare(
      `SELECT u.*,
              EXISTS (
                SELECT 1 FROM urlaub_mitreisende um
                WHERE um.urlaub_id = u.id AND um.mitreisender_id = ? AND um.mandant_id = u.mandant_id
              ) AS zugriff_mitglied
       FROM urlaube u
       WHERE u.id = ? AND u.mandant_id = ?`
    )
    .bind(ctx.mitreisenderId ?? '', urlaubId, ctx.mandantId)
    .first<Vacation & { zugriff_mitglied: number }>()
  if (!row) return null

  const { zugriff_mitglied, ...urlaub } = row
  if (canSeeAllVacations(ctx)) {
    return { urlaub, lesen: true, packen: canPackForAll(ctx), bearbeiten: canEditVacations(ctx) }
  }
  if (zugriffUeberTeilnahme(ctx) && ctx.mitreisenderId && zugriff_mitglied) {
    return { urlaub, lesen: true, packen: true, bearbeiten: false }
  }
  return null
}
