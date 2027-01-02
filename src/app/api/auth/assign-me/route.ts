import { NextResponse } from 'next/server'
import { isMitreisenderVerknuepft, setMitgliedMitreisender } from '@/lib/db/mitgliedschaften'
import { z } from 'zod'
import { legacyNull, withAuth, zOptId, apiErrorResponse } from '@/lib/api-handler'

const assignSchema = z.object({ mitreisenderId: zOptId.nullish().transform(legacyNull) })

/**
 * Ordnet den aktuell eingeloggten Admin einem Mitreisenden zu.
 * Nur wenn der Mitreisende noch keinen User hat.
 */
export const POST = withAuth(
  async ({ db, body, userContext }) => {
    const mitreisenderId = body.mitreisenderId

    if (!mitreisenderId) {
      return apiErrorResponse(400, 'validation', 'mitreisenderId erforderlich')
    }

    const mitreisender = await db
      .prepare('SELECT id FROM mitreisende WHERE id = ? AND mandant_id = ?')
      .bind(mitreisenderId, userContext.mandantId)
      .first<{ id: string }>()

    if (!mitreisender) {
      return apiErrorResponse(404, 'not_found', 'Person nicht gefunden')
    }
    if (await isMitreisenderVerknuepft(db, userContext.mandantId, mitreisenderId)) {
      return apiErrorResponse(400, 'validation', 'Zu dieser Person gehört schon ein Konto')
    }

    const userId = userContext.userId
    if (userContext.mitreisenderId) {
      return apiErrorResponse(400, 'validation', 'Dein Konto gehört schon zu einer anderen Person')
    }

    await setMitgliedMitreisender(db, userContext.mandantId, userId, mitreisenderId)

    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/auth/assign-me', role: 'admin', schema: assignSchema }
)
