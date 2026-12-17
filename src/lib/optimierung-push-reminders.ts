/**
 * Tägliche Push-Erinnerungen für Optimierungen (4 und 2 Wochen vor faellig_am).
 * Mehrere fällige Einträge → eine Sammel-Benachrichtigung pro Reminder-Abstand.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { differenceCalendarDays } from '@/lib/app-timezone'
import { buildOptimierungDuePush } from '@/lib/push-notifications'
import { sendPushToUser } from '@/lib/web-push'
import { recalculateAllOptimierungFaelligkeiten } from '@/lib/db/optimierungen'
import { USER_ROLES } from '@/lib/user-roles'
import { canReceiveOptimierungPush } from '@/lib/faehigkeiten'

/** Rollen mit Optimierungs-Push – aus der Fähigkeit abgeleitet (#348) */
const OPTIMIERUNG_PUSH_ROLES = USER_ROLES.filter((role) => canReceiveOptimierungPush({ role }))

export const OPTIMIERUNG_REMINDER_WEEKS = [4, 2] as const
export type OptimierungReminderWeeks = (typeof OPTIMIERUNG_REMINDER_WEEKS)[number]

type DueRow = {
  id: string
  mandant_id: string
  titel: string
  faellig_am: string
  push_reminder_4w_sent: number
  push_reminder_2w_sent: number
}

async function listAdminUsersWithOptimierungPush(
  db: D1Database,
  mandantId: string
): Promise<string[]> {
  const res = await db
    .prepare(
      // Rolle im jeweiligen Team (#402/#403)
      `SELECT DISTINCT u.id AS id
       FROM users u
       JOIN mandant_mitglieder mm ON mm.user_id = u.id AND mm.mandant_id = ?
       WHERE mm.rolle IN (${OPTIMIERUNG_PUSH_ROLES.map(() => '?').join(', ')})
         AND u.push_notifications_enabled = 1
         AND COALESCE(u.push_optimierung_faelligkeit, 1) != 0
         AND EXISTS (
           SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id
         )`
    )
    .bind(mandantId, ...OPTIMIERUNG_PUSH_ROLES)
    .all<{ id: string }>()
  return (res.results || []).map((r) => r.id)
}

async function markReminderSent(
  db: D1Database,
  mandantId: string,
  ids: string[],
  weeks: OptimierungReminderWeeks
): Promise<void> {
  if (ids.length === 0) return
  const col = weeks === 4 ? 'push_reminder_4w_sent' : 'push_reminder_2w_sent'
  const placeholders = ids.map(() => '?').join(', ')
  await db
    .prepare(`UPDATE optimierungen SET ${col} = 1 WHERE mandant_id = ? AND id IN (${placeholders})`)
    .bind(mandantId, ...ids)
    .run()
}

/**
 * Prüft fällige Optimierungen und sendet Push an Admins mit aktivierter Präferenz.
 * Exakt 28 bzw. 14 Kalendertage vor `faellig_am` (App-Zeitzone).
 * Pro Abstand (4w / 2w) höchstens eine Sammel-Benachrichtigung.
 */
/** Tageslauf eines Teams (#408); `today` in der Team-Zeitzone */
export async function processOptimierungFaelligkeitPush(
  db: D1Database,
  mandantId: string,
  today: string
): Promise<{ checked: number; notified: number; pushes: number }> {
  await recalculateAllOptimierungFaelligkeiten(db, mandantId)

  const res = await db
    .prepare(
      `SELECT id, mandant_id, titel, faellig_am,
              COALESCE(push_reminder_4w_sent, 0) AS push_reminder_4w_sent,
              COALESCE(push_reminder_2w_sent, 0) AS push_reminder_2w_sent
       FROM optimierungen
       WHERE mandant_id = ?
         AND faellig_am IS NOT NULL
         AND faellig_am != ''
         AND status IN ('geplant', 'in_arbeit')
       ORDER BY titel COLLATE NOCASE ASC`
    )
    .bind(mandantId)
    .all<DueRow>()

  const rows = res.results || []
  if (rows.length === 0) return { checked: 0, notified: 0, pushes: 0 }
  const { notified, pushes } = await processTeam(db, mandantId, rows, today)
  return { checked: rows.length, notified, pushes }
}

async function processTeam(
  db: D1Database,
  mandantId: string,
  rows: DueRow[],
  today: string
): Promise<{ notified: number; pushes: number }> {
  const recipients = await listAdminUsersWithOptimierungPush(db, mandantId)
  if (recipients.length === 0) {
    return { notified: 0, pushes: 0 }
  }

  const buckets = new Map<
    OptimierungReminderWeeks,
    { faelligAm: string; items: Array<{ id: string; titel: string }> }
  >()

  for (const row of rows) {
    const daysUntil = differenceCalendarDays(row.faellig_am, today)
    const weeks: OptimierungReminderWeeks | null =
      daysUntil === 28 ? 4 : daysUntil === 14 ? 2 : null
    if (!weeks) continue

    const alreadySent =
      weeks === 4 ? row.push_reminder_4w_sent !== 0 : row.push_reminder_2w_sent !== 0
    if (alreadySent) continue

    const bucket = buckets.get(weeks)
    if (bucket) {
      bucket.items.push({ id: row.id, titel: row.titel })
    } else {
      buckets.set(weeks, {
        faelligAm: row.faellig_am,
        items: [{ id: row.id, titel: row.titel }],
      })
    }
  }

  let notified = 0
  let pushes = 0

  for (const weeks of OPTIMIERUNG_REMINDER_WEEKS) {
    const bucket = buckets.get(weeks)
    if (!bucket || bucket.items.length === 0) continue

    const payload = buildOptimierungDuePush({
      items: bucket.items,
      faelligAm: bucket.faelligAm,
      weeksBefore: weeks,
    })

    let anySent = false
    for (const userId of recipients) {
      const result = await sendPushToUser(db, userId, payload)
      pushes += result.sent
      if (result.sent > 0) anySent = true
    }
    // Flags setzen, auch ohne erfolgreichen Versand – vermeidet Spam bei erneutem Cron
    await markReminderSent(
      db,
      mandantId,
      bucket.items.map((i) => i.id),
      weeks
    )
    if (anySent) notified += 1
  }

  return { notified, pushes }
}
