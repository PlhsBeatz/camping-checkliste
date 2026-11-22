import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { updateUserMitreisender, updateMitreisenderUserId } from '@/lib/db/users'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { logger } from '@/lib/logger'
import { z } from 'zod'
import { legacyNull, parseJsonBody, zOptId } from '@/lib/api-handler'

const assignSchema = z.object({ mitreisenderId: zOptId.nullish().transform(legacyNull) })


/**
 * Ordnet den aktuell eingeloggten Admin einem Mitreisenden zu.
 * Nur wenn der Mitreisende noch keinen User hat.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminCheck = requireAdmin(auth.userContext)
    if (adminCheck) return adminCheck

    const parsedBody = await parseJsonBody(request, assignSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const mitreisenderId = body.mitreisenderId

    if (!mitreisenderId) {
      return NextResponse.json(
        { success: false, error: 'mitreisenderId erforderlich' },
        { status: 400 }
      )
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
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

    const userId = auth.userContext.userId
    if (auth.userContext.mitreisenderId) {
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
  } catch (error) {
    logger.error('Assign-me error', error, { route: '/api/auth/assign-me' })
    return NextResponse.json(
      { success: false, error: 'Zuordnung fehlgeschlagen' },
      { status: 500 }
    )
  }
}
