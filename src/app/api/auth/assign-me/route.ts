import { NextResponse } from 'next/server'
import { isMitreisenderVerknuepft, setMitgliedMitreisender } from '@/lib/db/mitgliedschaften'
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
      .prepare('SELECT id FROM mitreisende WHERE id = ? AND mandant_id = ?')
      .bind(mitreisenderId, userContext.mandantId)
      .first<{ id: string }>()

    if (!mitreisender) {
      return NextResponse.json(
        { success: false, error: 'Mitreisender nicht gefunden' },
        { status: 404 }
      )
    }
    if (await isMitreisenderVerknuepft(db, userContext.mandantId, mitreisenderId)) {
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

    await setMitgliedMitreisender(db, userContext.mandantId, userId, mitreisenderId)

    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/auth/assign-me', role: 'admin', schema: assignSchema }
)
