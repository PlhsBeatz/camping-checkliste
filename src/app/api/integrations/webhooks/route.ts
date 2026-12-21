import { NextResponse } from 'next/server'
import { getPackingItems } from '@/lib/db/packing'
import { getVacations } from '@/lib/db/vacations'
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
import { legacyNull, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { requireManageIntegrations } from '@/lib/api-auth'
import { z } from 'zod'

/** Ziel-URL eines Webhooks: nur `https:` – Ereignisse und Signatur nicht im Klartext übertragen */
const zWebhookUrl = zText(2000).refine(
  (v) => {
    try {
      return v === '' || new URL(v).protocol === 'https:'
    } catch {
      return false
    }
  },
  { message: 'Die URL muss mit https:// beginnen' }
)

const createSchema = z.object({
  name: zText(100).nullish().transform(legacyNull),
  url: zWebhookUrl.nullish().transform(legacyNull),
  enabled_events: z.array(z.string().max(100)).max(50).nullish().transform(legacyNull),
})

const updateSchema = z.object({
  id: zOptId.nullish().transform(legacyNull),
  name: zText(100).nullish().transform(legacyNull),
  url: zWebhookUrl.nullish().transform(legacyNull),
  enabled: z.boolean().nullish().transform(legacyNull),
  enabled_events: z.array(z.string().max(100)).max(50).nullish().transform(legacyNull),
})

const actionSchema = z.object({ id: zOptId.nullish().transform(legacyNull), action: zText(50).nullish().transform(legacyNull) })

const idQuery = z.object({ id: zOptId.optional() })

function parseEventTypes(v: unknown): IntegrationEventType[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v.filter((e): e is IntegrationEventType =>
    (ALL_INTEGRATION_EVENT_TYPES as readonly string[]).includes(String(e))
  )
}

export const GET = withAuth(
  async ({ db, tenant }) => {
    const webhooks = await listIntegrationWebhooks(db, tenant.id)
    return NextResponse.json({ success: true, data: webhooks })
  },
  { route: 'GET /api/integrations/webhooks', permission: requireManageIntegrations }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const name = body.name?.trim()
    const url = body.url?.trim()
    if (!name || !url) {
      return apiErrorResponse(400, 'validation', 'name und url sind erforderlich')
    }

    const signing_secret = generateWebhookSecret()
    const created = await createIntegrationWebhook(db, tenant.id, {
      name,
      url,
      signing_secret,
      enabled_events: parseEventTypes(body.enabled_events),
    })
    if (!created) {
      return apiErrorResponse(500, 'internal', 'Webhook konnte nicht erstellt werden')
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
  },
  { route: 'POST /api/integrations/webhooks', permission: requireManageIntegrations, schema: createSchema }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    if (!body.id) {
      return apiErrorResponse(400, 'validation', 'id ist erforderlich')
    }

    const ok = await updateIntegrationWebhook(db, tenant.id, body.id, {
      name: body.name,
      url: body.url,
      enabled: body.enabled,
      enabled_events: parseEventTypes(body.enabled_events),
    })
    if (!ok) {
      return apiErrorResponse(404, 'not_found', 'Webhook nicht gefunden oder keine Änderung')
    }

    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/integrations/webhooks', permission: requireManageIntegrations, schema: updateSchema }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const id = query.id ?? null
    if (!id) {
      return apiErrorResponse(400, 'validation', 'id ist erforderlich')
    }

    const ok = await deleteIntegrationWebhook(db, tenant.id, id)
    if (!ok) {
      return apiErrorResponse(404, 'not_found', 'Webhook nicht gefunden')
    }

    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/integrations/webhooks', permission: requireManageIntegrations, query: idQuery }
)

export const PATCH = withAuth(
  async ({ db, body, tenant }) => {
    if (body.action !== 'test' || !body.id) {
      return apiErrorResponse(400, 'validation', 'action=test und id erforderlich')
    }

    const vacations = await getVacations(db, tenant.id)
    const vacation = findRelevantVacation(vacations)
    if (!vacation) {
      return apiErrorResponse(404, 'not_found', 'Kein Urlaub für Test-Event')
    }
    const items = await getPackingItems(db, tenant.id, vacation.id)
    const payload = buildTripStatusPayload(vacation, items)
    const result = await deliverTestWebhook(db, tenant.id, body.id, payload)

    return NextResponse.json({ success: result.success, data: result })
  },
  { route: 'PATCH /api/integrations/webhooks', permission: requireManageIntegrations, schema: actionSchema }
)
