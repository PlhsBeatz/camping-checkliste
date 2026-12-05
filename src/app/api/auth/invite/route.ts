import { NextResponse } from 'next/server'
import { z } from 'zod'
import { INVITABLE_ROLES } from '@/lib/user-roles'
import { createInvitation } from '@/lib/db/users'
import { ApiError, withAuth, zId } from '@/lib/api-handler'

const inviteSchema = z.object({
  mitreisenderId: zId,
  role: z.enum(INVITABLE_ROLES, 'role muss admin oder standard sein'),
})

// Rolle aus der DB (userContext), nicht aus dem JWT – sonst behält ein herabgestufter Admin seine Rechte
export const POST = withAuth(
  async ({ request, db, body, userContext }) => {
    const { mitreisenderId, role } = body

    const mitreisender = await db
      .prepare('SELECT user_id FROM mitreisende WHERE id = ?')
      .bind(mitreisenderId)
      .first<{ user_id: string | null }>()
    if (mitreisender?.user_id) {
      throw new ApiError(400, 'validation', 'Dieser Mitreisende hat bereits einen zugeordneten Benutzer')
    }

    const invite = await createInvitation(db, mitreisenderId, role, userContext.userId)
    if (!invite) {
      throw new Error('createInvitation lieferte kein Ergebnis')
    }

    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
    const proto = request.headers.get('x-forwarded-proto') ?? (host?.includes('localhost') ? 'http' : 'https')
    const baseUrl = host ? `${proto}://${host}` : (process.env.NEXT_PUBLIC_APP_URL ?? '')
    const link = `${baseUrl}/einladung/${invite.token}`

    return NextResponse.json({
      success: true,
      inviteId: invite.id,
      token: invite.token,
      link,
    })
  },
  { route: 'POST /api/auth/invite', schema: inviteSchema, role: 'admin' }
)
