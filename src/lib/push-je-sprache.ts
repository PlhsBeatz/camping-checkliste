/**
 * Push in der Sprache des Empfängers (#414): Empfänger nach Sprache gruppieren, je Sprache einen
 * Text bauen und verschicken. Eine Abfrage für alle Sprachen, nicht eine je Empfänger.
 */
import type { D1Database } from '@cloudflare/workers-types'
import type { Locale } from '@/i18n/config'
import { empfaengerNachSprache } from '@/lib/db/sprache'
import type { PushNotificationPayload } from '@/lib/push-notifications'
import { sendPushToUser } from '@/lib/web-push'

export async function sendePushJeSprache(
  db: D1Database,
  mandantId: string,
  userIds: readonly string[],
  bauen: (locale: Locale) => PushNotificationPayload
): Promise<{ sent: number; empfaengerErreicht: number }> {
  if (userIds.length === 0) return { sent: 0, empfaengerErreicht: 0 }
  let sent = 0
  let empfaengerErreicht = 0
  for (const gruppe of await empfaengerNachSprache(db, mandantId, userIds)) {
    const payload = bauen(gruppe.locale)
    for (const userId of gruppe.userIds) {
      const result = await sendPushToUser(db, userId, payload)
      sent += result.sent
      if (result.sent > 0) empfaengerErreicht += 1
    }
  }
  return { sent, empfaengerErreicht }
}
