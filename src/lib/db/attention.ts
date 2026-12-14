/**
 * Persistenz für Attention-Snooze (Haushalts-Feed), je Team (#403).
 */
import type { D1Database } from '@cloudflare/workers-types'

export type AttentionSnoozeRow = {
  item_key: string
  snoozed_until: string
  created_at: string
}

export async function getAttentionSnoozes(
  db: D1Database,
  mandantId: string
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  try {
    const res = await db
      .prepare('SELECT item_key, snoozed_until FROM attention_snooze WHERE mandant_id = ?')
      .bind(mandantId)
      .all<{ item_key: string; snoozed_until: string }>()
    for (const row of res.results || []) {
      if (row.item_key && row.snoozed_until) {
        map.set(row.item_key, row.snoozed_until)
      }
    }
  } catch (error) {
    console.error('Error getAttentionSnoozes:', error)
  }
  return map
}

export async function upsertAttentionSnooze(
  db: D1Database,
  mandantId: string,
  itemKey: string,
  snoozedUntil: string
): Promise<boolean> {
  try {
    await db
      .prepare(
        `INSERT INTO attention_snooze (mandant_id, item_key, snoozed_until, created_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(mandant_id, item_key) DO UPDATE SET snoozed_until = excluded.snoozed_until`
      )
      .bind(mandantId, itemKey, snoozedUntil)
      .run()
    return true
  } catch (error) {
    console.error('Error upsertAttentionSnooze:', error)
    return false
  }
}
