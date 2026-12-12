/**
 * Tägliche Push-Erinnerungen und Webhooks für Wartungs-Fälligkeiten.
 * Erinnerung: X Tage vor Fälligkeit (warnung_tage_vorher), einmal pro Zyklus.
 * Fälligkeit: am/ nach Fälligkeitstag, Webhook einmal pro Zyklus.
 */
import type { D1Database } from '@cloudflare/workers-types'
import {
  listFaelligkeitenDueForPush,
  listFaelligkeitenDueForWebhook,
  listUsersWithWartungPush,
  markFaelligkeitDueSent,
  markFaelligkeitPushSent,
  type Faelligkeit,
} from '@/lib/db/wartung'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'
import { buildWartungDuePush } from '@/lib/push-notifications'
import { sendPushToUser } from '@/lib/web-push'
import { todayInAppTimezone } from '@/lib/app-timezone'
import { buildWartungWebhookPayload } from '@/lib/wartung-webhook-payload'
import { buildWartungCloudEvent, deliverEventToAllWebhooks } from '@/lib/webhooks'

/** Fälligkeiten aus den Cron-Listen nach Team gruppieren (#403) */
function nachTeam(items: Faelligkeit[]): Map<string, Faelligkeit[]> {
  const map = new Map<string, Faelligkeit[]>()
  for (const item of items) {
    const mandantId = item.mandant_id ?? BESTAND_MANDANT_ID
    const list = map.get(mandantId) ?? []
    list.push(item)
    map.set(mandantId, list)
  }
  return map
}

export async function processWartungFaelligkeitPush(
  db: D1Database
): Promise<{
  reminder_checked: number
  reminder_notified: number
  reminder_pushes: number
  reminder_webhooks: number
  due_checked: number
  due_webhooks: number
}> {
  const today = todayInAppTimezone()

  const reminderItems = await listFaelligkeitenDueForPush(db)
  let reminderPushes = 0
  let reminderNotified = 0

  // Je Team: Push nur an dessen Mitglieder, Markierung nur auf dessen Fälligkeiten
  for (const [mandantId, items] of nachTeam(reminderItems)) {
    for (const item of items) {
      const payload = buildWartungWebhookPayload(item, 'reminder', today)
      // Webhooks sind noch nicht je Team getrennt – folgt mit dem Integrations-Modul (#403)
      await deliverEventToAllWebhooks(
        db,
        buildWartungCloudEvent('de.camping-packliste.wartung.reminder', payload)
      )
    }

    const recipients = await listUsersWithWartungPush(db, mandantId)
    if (recipients.length > 0) {
      const pushPayload = buildWartungDuePush({
        items: items.map((i) => ({
          id: i.id,
          name: i.name,
          ampel_status: i.ampel_status ?? 'bald_faellig',
          naechste_faelligkeit: i.naechste_faelligkeit,
        })),
        today,
      })

      for (const userId of recipients) {
        const result = await sendPushToUser(db, userId, pushPayload)
        reminderPushes += result.sent
        if (result.sent > 0) reminderNotified = 1
      }
    }

    await markFaelligkeitPushSent(
      db,
      mandantId,
      items.map((i) => i.id)
    )
  }

  const dueItems = await listFaelligkeitenDueForWebhook(db)
  for (const [mandantId, items] of nachTeam(dueItems)) {
    for (const item of items) {
      const payload = buildWartungWebhookPayload(item, 'due', today)
      await deliverEventToAllWebhooks(
        db,
        buildWartungCloudEvent('de.camping-packliste.wartung.due', payload)
      )
    }
    await markFaelligkeitDueSent(
      db,
      mandantId,
      items.map((i) => i.id)
    )
  }

  return {
    reminder_checked: reminderItems.length,
    reminder_notified: reminderNotified,
    reminder_pushes: reminderPushes,
    reminder_webhooks: reminderItems.length,
    due_checked: dueItems.length,
    due_webhooks: dueItems.length,
  }
}
