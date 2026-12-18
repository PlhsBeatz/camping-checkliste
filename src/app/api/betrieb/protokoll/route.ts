import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api-handler'
import { ladeProtokoll } from '@/lib/betrieb/protokoll'

/** Betriebsbereich (#410): die letzten Betreiber-Aktionen */
export const GET = withAuth(
  async ({ db }) => NextResponse.json({ success: true, data: await ladeProtokoll(db) }),
  { route: 'GET /api/betrieb/protokoll', operator: true }
)
