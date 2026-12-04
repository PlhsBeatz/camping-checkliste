import { NextResponse } from 'next/server'
import { updateUserMitreisender, updateMitreisenderUserId } from '@/lib/db/users'
import { z } from 'zod'
import { legacyNull, withAuth, zOptId } from '@/lib/api-handler'

const assignSchema = z.object({ mitreisenderId: zOptId.nullish().transform(legacyNull) })

/**
 * Ordnet den aktuell eingeloggten Admin einem Mitreisenden zu.
 * Nur wenn der Mitreisende noch keinen User hat.
 */
export const POST = withAuth(
  async ({ db, body, userContext }) => {
    const mitreisenderId = body.mitreisenderId

    if (!mitreisenderId) {
      return NextResponse.json(
        { success: false, error: 'mitreisenderId erforderlich' },
        { status: 400 }
      )
    }

    const mitreisender = await db
      .prepare('SELECT user_id FROM mitreisende WHERE id = ?')
      .bind(mitreisenderId)
      .first<{ user_id: string | null }>()

    if (!mitreisender) {
      return NextResponse.json(
        { success: false, error: 'Mitreisender nicht gefunden' },
        { status: 404 }
      )
    }
    if (mitreisender.user_id) {
      return NextResponse.json(
        { success: false, error: 'Dieser Mitreisende hat bereits einen zugeordneten Benutzer' },
        { status: 400 }
      )
    }

    const userId = userContext.userId
    if (userContext.mitreisenderId) {
      return NextResponse.json(
        {
          success: false,
          error: 'Ihr Benutzerkonto ist bereits einem Mitreisenden zugeordnet',
        },
        { status: 400 }
      )
    }

    await updateUserMitreisender(db, userId, mitreisenderId)
    await updateMitreisenderUserId(db, mitreisenderId, userId)

    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/auth/assign-me', role: 'admin', schema: assignSchema }
)
