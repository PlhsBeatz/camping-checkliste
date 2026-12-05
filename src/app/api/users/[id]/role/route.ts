import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getUserById, updateUserRole } from '@/lib/db/users'
import { isSystemAdminRole, USER_ROLES } from '@/lib/user-roles'
import { assignableRoles, canManageOwners, canManageUserWithRole } from '@/lib/faehigkeiten'
import { ApiError, withAuth } from '@/lib/api-handler'

const roleSchema = z.object({
  role: z.enum(USER_ROLES, 'Ungültige Rolle'),
})

export const PUT = withAuth<{ id: string }, typeof roleSchema>(
  async ({ db, body, params, userContext }) => {
    const { id } = params
    const { role } = body
    if (!assignableRoles(userContext).includes(role)) {
      throw new ApiError(403, 'forbidden', 'Nur System-Administratoren können system_admin vergeben')
    }

    const target = await getUserById(db, id)
    if (!target) throw new ApiError(404, 'not_found', 'Benutzer nicht gefunden')
    // Haushalts-Admins dürfen System-Admins nicht herabstufen
    if (!canManageUserWithRole(userContext, target.role)) {
      throw new ApiError(403, 'forbidden', 'Nur System-Administratoren können die Rolle eines System-Admins ändern')
    }

    if (id === userContext.userId && canManageOwners(userContext) && !isSystemAdminRole(role)) {
      throw new ApiError(400, 'validation', 'Sie können Ihre eigene system_admin-Rolle nicht entfernen')
    }

    const success = await updateUserRole(db, id, role)
    if (!success) throw new Error('updateUserRole fehlgeschlagen')
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/users/[id]/role', schema: roleSchema, role: 'admin' }
)
