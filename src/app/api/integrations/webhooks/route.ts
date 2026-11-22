import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getPackingItems } from '@/lib/db/packing'
import { getVacations } from '@/lib/db/vacations'
import { requireAuth, requireSystemAdmin } from '@/lib/api-auth'
import {
  ALL_INTEGRATION_EVENT_TYPES,
  createIntegrationWebhook,
  deleteIntegrationWebhook,
  generateWebhookSecret,
  listIntegrationWebhooks,
  updateIntegrationWebhook,
  type IntegrationEventType,
} from '@/lib/integration-db'
import { buildTripStatusPayload, findRelevantVacation } from '@/lib/trip-readiness'
import { deliverTestWebhook } from '@/lib/webhooks'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({
  name: zText(100).nullish().transform(legacyNull),
  url: zText(2000).nullish().transform(legacyNull),
  enabled_events: z.array(z.string().max(100)).max(50).nullish().transform(legacyNull),
})

const updateSchema = z.object({
  id: zOptId.nullish().transform(legacyNull),
  name: zText(100).nullish().transform(legacyNull),
  url: zText(2000).nullish().transform(legacyNull),
  enabled: z.boolean().nullish().transform(legacyNull),
  enabled_events: z.array(z.string().max(100)).max(50).nullish().transform(legacyNull),
})

const actionSchema = z.object({ id: zOptId.nullish().transform(legacyNull), action: zText(50).nullish().transform(legacyNull) })


function parseEventTypes(v: unknown): IntegrationEventType[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v.filter((e): e is IntegrationEventType =>
    (ALL_INTEGRATION_EVENT_TYPES as readonly string[]).includes(String(e))
  )
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireSystemAdmin(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const webhooks = await listIntegrationWebhooks(db)
    return NextResponse.json({ success: true, data: webhooks })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/integrations/webhooks')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireSystemAdmin(auth.userContext)
    if (adminErr) return adminErr

    const parsedBody = await parseJsonBody(request, createSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const name = body.name?.trim()
    const url = body.url?.trim()
    if (!name || !url) {
      return NextResponse.json({ error: 'name und url sind erforderlich' }, { status: 400 })
    }

    const signing_secret = generateWebhookSecret()
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const created = await createIntegrationWebhook(db, {
      name,
      url,
      signing_secret,
      enabled_events: parseEventTypes(body.enabled_events),
    })
    if (!created) {
      return NextResponse.json({ error: 'Webhook konnte nicht erstellt werden' }, { status: 500 })
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          id: created.id,
          name,
          url,
          signing_secret: created.signing_secret,
          enabled_events: parseEventTypes(body.enabled_events) ?? [...ALL_INTEGRATION_EVENT_TYPES],
        },
      },
      { status: 201 }
    )
  } catch (error: unknown) {
    return serverError(error, 'POST /api/integrations/webhooks')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireSystemAdmin(auth.userContext)
    if (adminErr) return adminErr

    const parsedBody = await parseJsonBody(request, updateSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (!body.id) {
      return NextResponse.json({ error: 'id ist erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const ok = await updateIntegrationWebhook(db, body.id, {
      name: body.name,
      url: body.url,
      enabled: body.enabled,
      enabled_events: parseEventTypes(body.enabled_events),
    })
    if (!ok) {
      return NextResponse.json({ error: 'Webhook nicht gefunden oder keine Änderung' }, { status: 404 })
    }

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/integrations/webhooks')
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireSystemAdmin(auth.userContext)
    if (adminErr) return adminErr

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    if (!id) {
      return NextResponse.json({ error: 'id ist erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const ok = await deleteIntegrationWebhook(db, id)
    if (!ok) {
      return NextResponse.json({ error: 'Webhook nicht gefunden' }, { status: 404 })
    }

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/integrations/webhooks')
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireSystemAdmin(auth.userContext)
    if (adminErr) return adminErr

    const parsedBody = await parseJsonBody(request, actionSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (body.action !== 'test' || !body.id) {
      return NextResponse.json({ error: 'action=test und id erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const vacations = await getVacations(db)
    const vacation = findRelevantVacation(vacations)
    if (!vacation) {
      return NextResponse.json({ error: 'Kein Urlaub für Test-Event' }, { status: 404 })
    }
    const items = await getPackingItems(db, vacation.id)
    const payload = buildTripStatusPayload(vacation, items)
    const result = await deliverTestWebhook(db, body.id, payload)

    return NextResponse.json({ success: result.success, data: result })
  } catch (error: unknown) {
    return serverError(error, 'PATCH /api/integrations/webhooks')
  }
}
