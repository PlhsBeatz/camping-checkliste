import { NextResponse } from 'next/server'
import { ApiError } from '@/lib/api-handler'
import { getTeamR2, type CloudflareEnv } from '@/lib/db/client'

export const MAIL_NICHT_GEFUNDEN = 'E-Mail nicht gefunden'

/**
 * Original einer Buchungsmail als Roh-Datei ausliefern (#201). Rechte prüft die Route vorher. Der Worker
 * reicht die Datei nur durch, zerlegt wird sie im Browser (`mail-ansicht.ts`) – das spart CPU im Free Tier.
 */
export async function mailOriginalAntwort(
  env: CloudflareEnv,
  mandantId: string,
  key: string | null
): Promise<NextResponse> {
  if (!key) throw new ApiError(404, 'not_found', MAIL_NICHT_GEFUNDEN)
  const bucket = await getTeamR2(env, mandantId)
  if (!bucket) throw new ApiError(503, 'unavailable', 'CAMPING_PHOTOS ist nicht gebunden')
  const obj = await bucket.get(key)
  if (!obj) throw new ApiError(404, 'not_found', MAIL_NICHT_GEFUNDEN)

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
}
