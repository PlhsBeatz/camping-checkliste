import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getUserById, updateUserRole } from '@/lib/db/users'
import type { UserRole } from '@/lib/auth'
import { isSystemAdminRole } from '@/lib/auth'
import { ApiError, withAuth } from '@/lib/api-handler'

const ASSIGNABLE_BY_ADMIN: UserRole[] = ['admin', 'standard']
const ASSIGNABLE_BY_SYSTEM: UserRole[] = ['system_admin', 'admin', 'standard']

const roleSchema = z.object({
  role: z.enum(['system_admin', 'admin', 'standard'], 'Ungültige Rolle'),
})

export const PUT = withAuth<{ id: string }, typeof roleSchema>(
  async ({ db, body, params, userContext }) => {
    const { id } = params
    const { role } = body
    const actorIsSystem = isSystemAdminRole(userContext.role)

    const allowed = actorIsSystem ? ASSIGNABLE_BY_SYSTEM : ASSIGNABLE_BY_ADMIN
    if (!allowed.includes(role)) {
      throw new ApiError(403, 'forbidden', 'Nur System-Administratoren können system_admin vergeben')
    }

    const target = await getUserById(db, id)
    if (!target) throw new ApiError(404, 'not_found', 'Benutzer nicht gefunden')
    // Haushalts-Admins dürfen System-Admins nicht herabstufen
    if (isSystemAdminRole(target.role) && !actorIsSystem) {
      throw new ApiError(403, 'forbidden', 'Nur System-Administratoren können die Rolle eines System-Admins ändern')
    }

    if (id === userContext.userId && actorIsSystem && role !== 'system_admin') {
      throw new ApiError(400, 'validation', 'Sie können Ihre eigene system_admin-Rolle nicht entfernen')
    }

    const success = await updateUserRole(db, id, role)
    if (!success) throw new Error('updateUserRole fehlgeschlagen')
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/users/[id]/role', schema: roleSchema, role: 'admin' }
)
