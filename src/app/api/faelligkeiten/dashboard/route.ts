import { NextResponse } from 'next/server'
import { getFaelligkeitDashboard } from '@/lib/db/wartung'
import { requireReadWartung } from '@/lib/api-auth'
import { withAuth } from '@/lib/api-handler'

export const GET = withAuth(
  async ({ db, tenant }) => {
    const data = await getFaelligkeitDashboard(db, tenant.id)
    const res = NextResponse.json({ success: true, data })
    res.headers.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=120')
    return res
  },
  { modul: 'wartung', route: 'GET /api/faelligkeiten/dashboard', permission: requireReadWartung }
)
