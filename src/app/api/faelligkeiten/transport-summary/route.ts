import { NextResponse } from 'next/server'
import { getFaelligkeitCountByTransportIds } from '@/lib/db/wartung'
import { requireReadWartung } from '@/lib/api-auth'
import { withAuth } from '@/lib/api-handler'
import { z } from 'zod'

/** Kommagetrennte IDs */
const idsQuery = z.object({ ids: z.string().max(20_000).optional() })

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const idsParam = query.ids
    if (!idsParam?.trim()) {
      return NextResponse.json({ success: true, data: {} })
    }
    const ids = idsParam.split(',').map((s) => s.trim()).filter(Boolean)
    const map = await getFaelligkeitCountByTransportIds(db, tenant.id, ids)
    const data: Record<string, number> = {}
    map.forEach((v, k) => {
      data[k] = v
    })
    const res = NextResponse.json({ success: true, data })
    res.headers.set('Cache-Control', 'private, max-age=120, stale-while-revalidate=300')
    return res
  },
  { route: 'GET /api/faelligkeiten/transport-summary', query: idsQuery, permission: requireReadWartung }
)
