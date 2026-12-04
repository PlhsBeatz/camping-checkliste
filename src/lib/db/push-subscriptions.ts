/**
 * Web-Push-Subscriptions
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { PushSubscriptionRow } from './types'

// --- Web Push Subscriptions ---

export async function upsertPushSubscription(
  db: D1Database,
  userId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } }
): Promise<boolean> {
  try {
    const existing = await db
      .prepare('SELECT id FROM push_subscriptions WHERE endpoint = ?')
      .bind(subscription.endpoint)
      .first<{ id: string }>()
    const json = JSON.stringify(subscription)
    if (existing?.id) {
      await db
        .prepare(
          `UPDATE push_subscriptions SET user_id = ?, subscription_json = ?, updated_at = datetime('now') WHERE id = ?`
        )
        .bind(userId, json, existing.id)
        .run()
      return true
    }
    const id = crypto.randomUUID()
    await db
      .prepare(
        `INSERT INTO push_subscriptions (id, user_id, endpoint, subscription_json) VALUES (?, ?, ?, ?)`
      )
      .bind(id, userId, subscription.endpoint, json)
      .run()
    return true
  } catch (error) {
    console.error('Error upserting push subscription:', error)
    return false
  }
}

/** Abmelden durch den Benutzer: nur das eigene Abo zu diesem Endpoint löschen */
export async function deleteOwnPushSubscription(
  db: D1Database,
  userId: string,
  endpoint: string
): Promise<void> {
  await db
    .prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?')
    .bind(endpoint, userId)
    .run()
}

/** Systemweit, z. B. abgelaufene Abos (410) nach einem Versand aufräumen */
export async function deletePushSubscriptionByEndpoint(
  db: D1Database,
  endpoint: string
): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run()
    return true
  } catch (error) {
    console.error('Error deleting push subscription:', error)
    return false
  }
}

export async function getPushSubscriptionsForUser(
  db: D1Database,
  userId: string
): Promise<PushSubscriptionRow[]> {
  try {
    const result = await db
      .prepare('SELECT * FROM push_subscriptions WHERE user_id = ?')
      .bind(userId)
      .all<PushSubscriptionRow>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching push subscriptions:', error)
    return []
  }
}

export async function getAllPushSubscriptions(db: D1Database): Promise<PushSubscriptionRow[]> {
  try {
    const result = await db.prepare('SELECT * FROM push_subscriptions').all<PushSubscriptionRow>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching all push subscriptions:', error)
    return []
  }
}
