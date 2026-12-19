import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api-handler'
import { plattformStatus } from '@/lib/betrieb/plattform'

/** Betriebsbereich (#410): Stand der plattformweiten Einstellungen – nur „eingerichtet ja/nein“ */
export const GET = withAuth(
  async ({ env }) => {
    const data = plattformStatus({
      ...process.env,
      ...(env as unknown as Record<string, unknown>),
      // Build-Variable: steht nur als ausdrücklicher Verweis im Bundle, nicht in der Laufzeit-Umgebung
      NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
    })
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/betrieb/plattform', operator: true }
)
