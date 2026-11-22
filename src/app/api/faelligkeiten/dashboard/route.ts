import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getFaelligkeitDashboard } from '@/lib/db/wartung'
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
    const data = await getFaelligkeitDashboard(db)
    const res = NextResponse.json({ success: true, data })
    res.headers.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=120')
    return res
  } catch (error: unknown) {
    return serverError(error, 'GET /api/faelligkeiten/dashboard')
  }
}
