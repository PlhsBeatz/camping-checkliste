import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getAllFaelligkeitEquipmentLinks } from '@/lib/db/wartung'
import type { FaelligkeitAmpelStatus } from '@/lib/faelligkeit-status'
import { requireAuth, requireReadWartung } from '@/lib/api-auth'
import { serverError } from '@/lib/api-handler'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadWartung(auth.userContext)
    if (readErr) return readErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const { ampel, faelligkeitId } = await getAllFaelligkeitEquipmentLinks(db)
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
  } catch (error: unknown) {
    return serverError(error, 'GET /api/faelligkeiten/equipment-links')
  }
}
