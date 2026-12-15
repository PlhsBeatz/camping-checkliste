import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth } from '@/lib/api-handler'
import { requireViewApiNutzung } from '@/lib/api-auth'
import { listApiNutzung } from '@/lib/db/api-nutzung'

const query = z.object({ monate: z.coerce.number().int().min(1).max(36).optional() })

/** Nutzung von Google- und OpenRouter-APIs des aktiven Teams je Monat/Anbieter/Modul (#352, #403) */
export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const data = await listApiNutzung(db, tenant.id, query.monate ?? 12)
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/api-nutzung', permission: requireViewApiNutzung, query }
)
