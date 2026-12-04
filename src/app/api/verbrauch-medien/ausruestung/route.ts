import { NextResponse } from 'next/server'
import { getVerbrauchMedienAusruestungLinks } from '@/lib/db/verbrauch'
import { requireReadWartung } from '@/lib/api-auth'
import { withAuth } from '@/lib/api-handler'

/** Alle Medium↔Ausrüstung-Links in einer Abfrage (kein N+1 pro Medium). */
export const GET = withAuth(
  async ({ db }) => {
    const links = await getVerbrauchMedienAusruestungLinks(db)
    return NextResponse.json({ success: true, data: links })
  },
  { route: 'GET /api/verbrauch-medien/ausruestung', permission: requireReadWartung }
)
