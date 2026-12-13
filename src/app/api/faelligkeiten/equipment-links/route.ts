import { NextResponse } from 'next/server'
import { getAllFaelligkeitEquipmentLinks } from '@/lib/db/wartung'
import type { FaelligkeitAmpelStatus } from '@/lib/faelligkeit-status'
import { requireReadWartung } from '@/lib/api-auth'
import { withAuth } from '@/lib/api-handler'

export const GET = withAuth(
  async ({ db, tenant }) => {
    const { ampel, faelligkeitId } = await getAllFaelligkeitEquipmentLinks(db, tenant.id)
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
    res.headers.set('Cache-Control', 'private, no-store')
    return res
  },
  { route: 'GET /api/faelligkeiten/equipment-links', permission: requireReadWartung }
)
