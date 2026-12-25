import { NextResponse } from 'next/server'
import { getStayEmailOriginal } from '@/lib/booking-db'
import { ApiError, withAuth } from '@/lib/api-handler'
import { getTeamR2 } from '@/lib/db/client'
import { requireUrlaubZugriff } from '@/lib/vacation-access'

const NICHT_GEFUNDEN = 'E-Mail nicht gefunden'

/**
 * Original einer Buchungsmail als Roh-Datei (#201). Der Worker reicht sie nur durch, zerlegt wird sie
 * im Browser (`src/lib/mail-ansicht.ts`) – das spart CPU im Free Tier.
 */
export const GET = withAuth<{ id: string; emailId: string }>(
  async ({ db, env, params, userContext, tenant }) => {
    // Eine Abfrage für Station, Mail und Schlüssel; ohne Zugriff auf den Urlaub wie unbekannt (404)
    const mail = await getStayEmailOriginal(db, tenant.id, params.id, params.emailId)
    if (!mail) throw new ApiError(404, 'not_found', NICHT_GEFUNDEN)
    await requireUrlaubZugriff(db, userContext, mail.urlaub_id)
    if (!mail.r2_object_key) throw new ApiError(404, 'not_found', NICHT_GEFUNDEN)

    const bucket = await getTeamR2(env, tenant.id)
    if (!bucket) throw new ApiError(503, 'unavailable', 'CAMPING_PHOTOS ist nicht gebunden')
    const obj = await bucket.get(mail.r2_object_key)
    if (!obj) throw new ApiError(404, 'not_found', NICHT_GEFUNDEN)

    return new NextResponse(obj.body as unknown as ReadableStream, {
      status: 200,
      headers: {
        'Content-Type': 'message/rfc822',
        'Content-Length': String(obj.size),
        // Fremder Inhalt: nie als Seite anzeigen, nirgends zwischenspeichern
        'Content-Disposition': 'attachment; filename="buchungsmail.eml"',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  },
  { route: 'GET /api/vacations/stays/[id]/emails/[emailId]/original' }
)
