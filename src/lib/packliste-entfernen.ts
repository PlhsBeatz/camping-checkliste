/**
 * Entfernen in der Packliste prüfen (für Routen unter `withAuth`): Mitglieder entfernen nur, was
 * ihren eigenen Haushalt betrifft; Einträge anderer Haushalte bleiben stehen. Regeln in
 * `faehigkeiten.ts` (`canDeletePackingItem`, `canRemovePackAssignment`).
 */

import type { D1Database } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import { ladeEntfernenKontext } from '@/lib/db/packliste-entfernen'
import { canDeletePackingItem, canPackForAll, canRemovePackAssignment, type Akteur } from '@/lib/faehigkeiten'

const KEIN_RECHT = 'Einträge anderer Haushalte können Sie nicht entfernen'

/**
 * Wirft 403, wenn einer der Einträge bzw. eine der Zuordnungen nicht entfernt werden darf.
 * Unbekannte Einträge übergeht die Prüfung – die Routen behandeln sie wie bisher (bereits gelöscht).
 */
export async function requireEntfernenErlaubt(
  db: D1Database,
  akteur: Akteur,
  mandantId: string,
  urlaubId: string,
  vorhaben: { eintraege?: string[]; zuordnungen?: { packingItemId: string; mitreisenderId: string }[] }
): Promise<void> {
  // Admins/Inhaber: keine Abfragen nötig
  if (canPackForAll(akteur)) return
  const eintraege = vorhaben.eintraege ?? []
  const zuordnungen = vorhaben.zuordnungen ?? []
  if (eintraege.length === 0 && zuordnungen.length === 0) return

  const ctx = await ladeEntfernenKontext(db, mandantId, urlaubId, [
    ...eintraege,
    ...zuordnungen.map((z) => z.packingItemId),
  ])
  const teilnehmerIds = [...ctx.teilnehmer.keys()]

  for (const id of eintraege) {
    const eintrag = ctx.eintraege.get(id)
    if (eintrag && !canDeletePackingItem(akteur, eintrag, teilnehmerIds)) {
      throw new ApiError(403, 'forbidden', KEIN_RECHT)
    }
  }
  for (const z of zuordnungen) {
    if (!ctx.eintraege.has(z.packingItemId)) continue
    const person = ctx.teilnehmer.get(z.mitreisenderId) ?? {
      id: z.mitreisenderId,
      personentyp: 'erwachsen' as const,
      gruppe_id: null,
    }
    if (!canRemovePackAssignment(akteur, person, teilnehmerIds)) {
      throw new ApiError(403, 'forbidden', KEIN_RECHT)
    }
  }
}
