import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getFaelligkeitCountByTransportIds } from '@/lib/db/wartung'
import { requireAuth, requireReadWartung } from '@/lib/api-auth'
import { serverError } from '@/lib/api-handler'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadWartung(auth.userContext)
    if (readErr) return readErr
    const { searchParams } = new URL(request.url)
    const idsParam = searchParams.get('ids')
    if (!idsParam?.trim()) {
      return NextResponse.json({ success: true, data: {} })
    }
    const ids = idsParam.split(',').map((s) => s.trim()).filter(Boolean)
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const map = await getFaelligkeitCountByTransportIds(db, ids)
    const data: Record<string, number> = {}
    map.forEach((v, k) => {
      data[k] = v
    })
    const res = NextResponse.json({ success: true, data })
    res.headers.set('Cache-Control', 'private, max-age=120, stale-while-revalidate=300')
    return res
  } catch (error: unknown) {
    return serverError(error, 'GET /api/faelligkeiten/transport-summary')
  }
}
