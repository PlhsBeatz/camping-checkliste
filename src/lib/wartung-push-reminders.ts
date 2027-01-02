/**
 * Tägliche Push-Erinnerungen und Webhooks für Wartungs-Fälligkeiten.
 * Erinnerung: X Tage vor Fälligkeit (warnung_tage_vorher), einmal pro Zyklus.
 * Fälligkeit: am/ nach Fälligkeitstag, Push und Webhook einmal pro Zyklus.
 * Nachhaken: eine Woche nach dem Termin noch ein Push, falls nichts erledigt ist.
 */
import type { D1Database } from '@cloudflare/workers-types'
import {
  listFaelligkeitenDueForPush,
  listFaelligkeitenDueForWebhook,
  listFaelligkeitenUeberfaelligSeit,
  listUsersWithWartungPush,
  markFaelligkeitDueSent,
  markFaelligkeitPushSent,
} from '@/lib/db/wartung'
import { buildWartungDuePush } from '@/lib/push-notifications'
import { sendePushJeSprache } from '@/lib/push-je-sprache'
import { buildWartungWebhookPayload } from '@/lib/wartung-webhook-payload'
import { buildWartungCloudEvent, deliverEventToAllWebhooks } from '@/lib/webhooks'

const NACHHAKEN_NACH_TAGEN = 7

/** Tageslauf eines Teams (#408): Erinnerungen und „fällig“-Webhooks, `today` in der Team-Zeitzone */
export async function processWartungFaelligkeitPush(
  db: D1Database,
  mandantId: string,
  today: string
): Promise<{
  reminder_checked: number
  reminder_notified: number
  reminder_pushes: number
  reminder_webhooks: number
  due_checked: number
  due_webhooks: number
}> {
  const reminderItems = await listFaelligkeitenDueForPush(db, mandantId, today)
  const dueItems = await listFaelligkeitenDueForWebhook(db, mandantId, today)
  const nachhaken = await listFaelligkeitenUeberfaelligSeit(db, mandantId, today, NACHHAKEN_NACH_TAGEN)
  // Ein gemeinsamer Push je Tag, jeder Termin darin nur einmal
  const pushItems = [
    ...new Map([...reminderItems, ...dueItems, ...nachhaken].map((i) => [i.id, i] as const)).values(),
  ]
  let reminderPushes = 0
  let reminderNotified = 0

  if (reminderItems.length > 0) {
    for (const item of reminderItems) {
      const payload = buildWartungWebhookPayload(item, 'reminder', today)
      await deliverEventToAllWebhooks(
        db,
        mandantId,
        buildWartungCloudEvent('de.camping-packliste.wartung.reminder', payload)
      )
    }
  }

  if (pushItems.length > 0) {
    const recipients = await listUsersWithWartungPush(db, mandantId)
    if (recipients.length > 0) {
      const result = await sendePushJeSprache(db, mandantId, recipients, (locale) =>
        buildWartungDuePush({
          items: pushItems.map((i) => ({
            id: i.id,
            name: i.name,
            ampel_status: i.ampel_status ?? 'bald_faellig',
            naechste_faelligkeit: i.naechste_faelligkeit,
          })),
          today,
          locale,
        })
      )
      reminderPushes += result.sent
      if (result.sent > 0) reminderNotified = 1
    }
  }

  if (reminderItems.length > 0) {
    await markFaelligkeitPushSent(
      db,
      mandantId,
      reminderItems.map((i) => i.id)
    )
  }

  if (dueItems.length > 0) {
    for (const item of dueItems) {
      const payload = buildWartungWebhookPayload(item, 'due', today)
      await deliverEventToAllWebhooks(
        db,
        mandantId,
        buildWartungCloudEvent('de.camping-packliste.wartung.due', payload)
      )
    }
    await markFaelligkeitDueSent(
      db,
      mandantId,
      dueItems.map((i) => i.id)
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
