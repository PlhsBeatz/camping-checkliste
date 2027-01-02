import { NextResponse } from 'next/server'
import { getFaelligkeitDashboard, getZuletztErledigt, type WartungUebersicht } from '@/lib/db/wartung'
import { APP_EINSTELLUNG, getAppEinstellung } from '@/lib/db/app-einstellungen'
import { requireReadWartung } from '@/lib/api-auth'
import { withAuth } from '@/lib/api-handler'

export const GET = withAuth(
  async ({ db, tenant }) => {
    const [dashboard, zuletzt, ausgeblendet] = await Promise.all([
      getFaelligkeitDashboard(db, tenant.id),
      getZuletztErledigt(db, tenant.id),
      getAppEinstellung<string[]>(db, tenant.id, APP_EINSTELLUNG.wartungVorschlaegeAusgeblendet),
    ])
    const data: WartungUebersicht = { ...dashboard, zuletzt, ausgeblendet: ausgeblendet ?? [] }
    const res = NextResponse.json({ success: true, data })
    res.headers.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=120')
    return res
  },
  { modul: 'wartung', route: 'GET /api/faelligkeiten/dashboard', permission: requireReadWartung }
)
