import { NextResponse } from 'next/server'
import { getMitgliedRolle, removeMitglied } from '@/lib/db/mitgliedschaften'
import { canManageUserWithRole } from '@/lib/faehigkeiten'
import { ApiError, withAuth } from '@/lib/api-handler'

/**
 * Mitglied aus dem aktiven Team entfernen (#405). Das Konto bleibt bestehen, ebenso der verknüpfte
 * Mitreisende (dann ohne Konto). Inhaber nur durch Inhaber, der letzte Inhaber gar nicht.
 */
export const DELETE = withAuth<{ id: string }>(
  async ({ db, params, userContext }) => {
    const { id } = params
    if (id === userContext.userId) {
      throw new ApiError(400, 'validation', 'Sie können sich nicht selbst aus dem Team entfernen')
    }
    // Nur Mitglieder des eigenen Teams; fremde Benutzer wie unbekannt (404)
    const targetRole = await getMitgliedRolle(db, userContext.mandantId, id)
    if (!targetRole) throw new ApiError(404, 'not_found', 'Benutzer nicht gefunden')
    if (!canManageUserWithRole(userContext, targetRole)) {
      throw new ApiError(403, 'forbidden', 'Nur Inhaber können einen Inhaber entfernen')
    }
    const ergebnis = await removeMitglied(db, userContext.mandantId, id)
    if (ergebnis === 'kein_mitglied') throw new ApiError(404, 'not_found', 'Benutzer nicht gefunden')
    if (ergebnis === 'letzter_inhaber') throw new ApiError(409, 'conflict', 'Ein Team braucht mindestens einen Inhaber')
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/users/[id]', role: 'admin' }
)
