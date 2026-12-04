import { NextResponse } from 'next/server'
import { getUserPushSettings } from '@/lib/db/users'
import { sendPushToUser } from '@/lib/web-push'
import { isPushNotificationPayload } from '@/lib/push-notifications'
import { isPushTypeEnabled } from '@/lib/push-settings'
import { withAuth } from '@/lib/api-handler'
import { z } from 'zod'

/** Form prüft isPushNotificationPayload; Schema nur für sauberes JSON-Parsing (400 statt 500) */
const payloadSchema = z.unknown()

/**
 * Client triggert Push (PWA hat GPS, SW nicht).
 * Akzeptiert typisierte Payloads – neue Typen in push-notifications.ts registrieren.
 */
export const POST = withAuth(
  async ({ db, body, userContext }) => {
    if (!isPushNotificationPayload(body)) {
      return NextResponse.json(
        { success: false, error: 'Ungültiges Push-Payload (schema_version, type, title, body, tag)' },
        { status: 400 }
      )
    }

    const pushSettings = await getUserPushSettings(db, userContext.userId)
    if (!pushSettings?.enabled) {
      return NextResponse.json({
        success: true,
        data: {
          sent: 0,
          failed: 0,
          hint: 'Push-Benachrichtigungen sind im Profil deaktiviert.',
        },
      })
    }
    if (!isPushTypeEnabled(body.type, pushSettings)) {
      return NextResponse.json({
        success: true,
        data: {
          sent: 0,
          failed: 0,
          hint: `Push-Typ „${body.type}“ ist in deinen Profil-Einstellungen deaktiviert.`,
        },
      })
    }

    const result = await sendPushToUser(db, userContext.userId, body)

    return NextResponse.json({
      success: true,
      data: {
        ...result,
        ...(result.sent === 0 && result.failed === 0
          ? {
              hint:
                'Kein Push-Abo für diesen Benutzer. Im Profil Push aktivieren und Benachrichtigungen im Browser erlauben.',
            }
          : {}),
        ...(result.sent === 0 && result.failed > 0 && result.errors?.length
          ? {
              hint:
                'Versand fehlgeschlagen – siehe errors[]. Bei 410: Push im Profil neu aktivieren. Bei 401/403: VAPID-Schlüssel prüfen.',
            }
          : {}),
      },
    })
  },
  { route: 'POST /api/push/notify', schema: payloadSchema }
)
