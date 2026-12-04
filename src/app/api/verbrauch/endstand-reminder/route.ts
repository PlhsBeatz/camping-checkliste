import { NextResponse } from 'next/server'
import { getUserPushSettings } from '@/lib/db/users'
import { getVacation } from '@/lib/db/vacations'
import { notifyVerbrauchEndstandForVacation } from '@/lib/verbrauch-endstand-push'
import { isPushTypeEnabled } from '@/lib/push-settings'
import { legacyNull, withAuth, zOptId } from '@/lib/api-handler'
import { requireVacationAccess } from '@/lib/vacation-access'
import { z } from 'zod'

const reminderSchema = z.object({ urlaubId: zOptId.nullish().transform(legacyNull) })

/**
 * Client: Heimkehr erkannt → Endstand-Push einmalig auslösen.
 */
export const POST = withAuth(
  async ({ db, body, userContext }) => {
    const urlaubId = body.urlaubId ?? ''
    if (!urlaubId) {
      return NextResponse.json(
        { success: false, error: 'urlaubId erforderlich' },
        { status: 400 }
      )
    }

    const vacation = await getVacation(db, urlaubId)
    if (!vacation) {
      return NextResponse.json(
        { success: false, error: 'Urlaub nicht gefunden' },
        { status: 404 }
      )
    }

    await requireVacationAccess(db, userContext, vacation.id)

    const pushSettings = await getUserPushSettings(db, userContext.userId)
    if (!pushSettings?.enabled || !isPushTypeEnabled('verbrauch_endstand', pushSettings)) {
      return NextResponse.json({
        success: true,
        data: {
          notified: false,
          alreadySent: false,
          mediaNames: [] as string[],
          hint: 'Push für Verbrauchs-Endstände ist deaktiviert.',
        },
      })
    }

    const result = await notifyVerbrauchEndstandForVacation(db, {
      urlaubId: vacation.id,
      urlaubTitel: vacation.titel,
      userId: userContext.userId,
    })

    return NextResponse.json({
      success: true,
      data: {
        notified: result.notified,
        alreadySent: result.alreadySent,
        mediaNames: result.mediaNames,
        pushes: result.pushes,
      },
    })
  },
  { route: 'POST /api/verbrauch/endstand-reminder', schema: reminderSchema }
)
