import { NextResponse } from 'next/server'
import { getFaelligkeitSummaryByEquipmentIds } from '@/lib/db/wartung'
import type { FaelligkeitAmpelStatus } from '@/lib/faelligkeit-status'
import { requireReadWartung } from '@/lib/api-auth'
import { withAuth } from '@/lib/api-handler'
import { z } from 'zod'

/** Kommagetrennte IDs */
const idsQuery = z.object({ ids: z.string().max(20_000).optional() })

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const idsParam = query.ids
    if (!idsParam?.trim()) {
      return NextResponse.json({
        success: true,
        data: { ampel: {}, faelligkeitId: {} },
      })
    }
    const ids = idsParam.split(',').map((s) => s.trim()).filter(Boolean)
    const { ampel, faelligkeitId } = await getFaelligkeitSummaryByEquipmentIds(db, tenant.id, ids)
    const ampelData: Record<string, FaelligkeitAmpelStatus> = {}
    const faelligkeitIdData: Record<string, string> = {}
    ampel.forEach((v, k) => {
      ampelData[k] = v
    })
    faelligkeitId.forEach((v, k) => {
      faelligkeitIdData[k] = v
    })
    const res = NextResponse.json({
      success: true,
      data: { ampel: ampelData, faelligkeitId: faelligkeitIdData },
    })
    res.headers.set('Cache-Control', 'private, max-age=120, stale-while-revalidate=300')
    return res
  },
  { modul: 'wartung', route: 'GET /api/faelligkeiten/equipment-ampel', query: idsQuery, permission: requireReadWartung }
)
