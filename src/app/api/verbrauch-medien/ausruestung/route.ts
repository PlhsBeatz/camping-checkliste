import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getVerbrauchMedienAusruestungLinks } from '@/lib/db/verbrauch'
import { requireAuth, requireReadWartung } from '@/lib/api-auth'
import { serverError } from '@/lib/api-handler'

/** Alle Medium↔Ausrüstung-Links in einer Abfrage (kein N+1 pro Medium). */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadWartung(auth.userContext)
    if (readErr) return readErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const links = await getVerbrauchMedienAusruestungLinks(db)
    return NextResponse.json({ success: true, data: links })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/verbrauch-medien/ausruestung')
  }
}
