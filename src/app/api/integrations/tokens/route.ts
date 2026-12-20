import { NextResponse } from 'next/server'
import {
  createIntegrationToken,
  listIntegrationTokens,
  revokeIntegrationToken,
} from '@/lib/integration-db'
import { legacyNull, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { requireManageIntegrations } from '@/lib/api-auth'
import { z } from 'zod'

const tokenSchema = z.object({ name: zText(100).nullish().transform(legacyNull) })
const idQuery = z.object({ id: zOptId.optional() })

export const GET = withAuth(
  async ({ db, tenant }) => {
    const tokens = await listIntegrationTokens(db, tenant.id)
    return NextResponse.json({ success: true, data: tokens })
  },
  { route: 'GET /api/integrations/tokens', permission: requireManageIntegrations }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const name = body.name?.trim()
    if (!name) {
      return apiErrorResponse(400, 'validation', 'name ist erforderlich')
    }

    const created = await createIntegrationToken(db, tenant.id, name)
    if (!created) {
      return apiErrorResponse(500, 'internal', 'Token konnte nicht erstellt werden')
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          id: created.id,
          name,
          token_prefix: created.prefix,
          token: created.token,
        },
      },
      { status: 201 }
    )
  },
  { route: 'POST /api/integrations/tokens', permission: requireManageIntegrations, schema: tokenSchema }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const id = query.id ?? null
    if (!id) {
      return apiErrorResponse(400, 'validation', 'id ist erforderlich')
    }

    const ok = await revokeIntegrationToken(db, tenant.id, id)
    if (!ok) {
      return apiErrorResponse(404, 'not_found', 'Token nicht gefunden oder bereits widerrufen')
    }

    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/integrations/tokens', permission: requireManageIntegrations, query: idQuery }
)
