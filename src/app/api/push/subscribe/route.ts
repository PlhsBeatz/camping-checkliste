import { NextResponse } from 'next/server'
import { deleteOwnPushSubscription, upsertPushSubscription } from '@/lib/db/push-subscriptions'
import { getVapidConfigStatus } from '@/lib/web-push'
import { legacyNull, withAuth, zText } from '@/lib/api-handler'
import { z } from 'zod'

const subscribeSchema = z.object({
  endpoint: zText(2000).nullish().transform(legacyNull),
  keys: z.object({ p256dh: zText(500).nullish().transform(legacyNull), auth: zText(500).nullish().transform(legacyNull) }).nullish().transform(legacyNull),
})

const unsubscribeSchema = z.object({ endpoint: zText(2000).nullish().transform(legacyNull) })

/** VAPID-Status und Diagnose (Push einrichten) */
export const GET = withAuth(
  async () => {
    const status = await getVapidConfigStatus()
    return NextResponse.json({
      success: true,
      data: {
        publicKey: status.publicKey ?? null,
        enabled: status.enabled,
        privateKeyConfigured: status.privateKeyConfigured,
        privateKeyParseFailed: status.privateKeyParseFailed,
        keyPairMatch: status.keyPairMatch,
        diagnostics: status.diagnostics,
        setupHint: status.setupHint,
      },
    })
  },
  { route: 'GET /api/push/subscribe' }
)

export const POST = withAuth(
  async ({ db, body, userContext }) => {
    if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
      return NextResponse.json(
        { success: false, error: 'Ungültige Push-Subscription' },
        { status: 400 }
      )
    }

    const ok = await upsertPushSubscription(db, userContext.userId, {
      endpoint: body.endpoint,
      keys: { p256dh: body.keys.p256dh, auth: body.keys.auth },
    })

    if (!ok) {
      return NextResponse.json({ success: false, error: 'Speichern fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/push/subscribe', schema: subscribeSchema }
)

export const DELETE = withAuth(
  async ({ db, body, userContext }) => {
    if (!body.endpoint) {
      return NextResponse.json({ success: false, error: 'endpoint required' }, { status: 400 })
    }

    // Nur das eigene Abo – fremde Endpoints bleiben unberührt (Antwort trotzdem success, wie bisher idempotent)
    await deleteOwnPushSubscription(db, userContext.userId, body.endpoint)
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/push/subscribe', schema: unsubscribeSchema }
)
