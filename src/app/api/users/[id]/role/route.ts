import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getMitgliedRolle, updateMitgliedRolle } from '@/lib/db/mitgliedschaften'
import { isOwnerRole, USER_ROLES } from '@/lib/user-roles'
import { assignableRoles, canManageOwners, canManageUserWithRole } from '@/lib/faehigkeiten'
import { ApiError, withAuth } from '@/lib/api-handler'

const roleSchema = z.object({
  role: z.enum(USER_ROLES, 'Ungültige Rolle'),
})

/** Rolle eines Mitglieds im aktiven Team ändern (#402) */
export const PUT = withAuth<{ id: string }, typeof roleSchema>(
  async ({ db, body, params, userContext }) => {
    const { id } = params
    const { role } = body
    if (!assignableRoles(userContext).includes(role)) {
      throw new ApiError(403, 'forbidden', 'Diese Rolle dürfen Sie nicht vergeben')
    }

    // Nur Mitglieder des eigenen Teams; fremde Benutzer wie unbekannt (404)
    const targetRole = await getMitgliedRolle(db, userContext.mandantId, id)
    if (!targetRole) throw new ApiError(404, 'not_found', 'Benutzer nicht gefunden')
    // Admins dürfen Inhaber nicht herabstufen
    if (!canManageUserWithRole(userContext, targetRole)) {
      throw new ApiError(403, 'forbidden', 'Nur Inhaber können die Rolle eines Inhabers ändern')
    }

    if (id === userContext.userId && canManageOwners(userContext) && !isOwnerRole(role)) {
      throw new ApiError(400, 'validation', 'Sie können Ihre eigene Inhaber-Rolle nicht entfernen')
    }

    const ergebnis = await updateMitgliedRolle(db, userContext.mandantId, id, role)
    if (ergebnis === 'kein_mitglied') throw new ApiError(404, 'not_found', 'Benutzer nicht gefunden')
    if (ergebnis === 'letzter_inhaber') {
      throw new ApiError(409, 'conflict', 'Ein Team braucht mindestens einen Inhaber')
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/users/[id]/role', schema: roleSchema, role: 'admin' }
)
