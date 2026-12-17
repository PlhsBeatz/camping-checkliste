import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSession, clearAuthCookie, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { userTokenVersion } from '@/lib/db/token-version'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getBenutzerMitMitgliedschaft, setLetzterMandant } from '@/lib/db/mitgliedschaften'
import { parseJsonBody, serverError, zId } from '@/lib/api-handler'
import { apiErrorResponse } from '@/lib/api-error-response'


const schema = z.object({ mandantId: zId })

/**
 * Aktives Team wechseln (#405): prüft die Mitgliedschaft im Ziel-Team, merkt es als zuletzt genutzt
 * und stellt ein neues JWT mit `mid` aus. Das Team kommt nie aus Body/Query einer Fach-Route –
 * nur hier wird es gewählt.
 *
 * Ohne `withAuth`, weil der Wechsel auch aus einem gesperrten Team heraus möglich sein muss
 * (withAuth antwortet dort mit 403 `tenant_locked`).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getSession(request)
    if (!session) return apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet')

    const parsed = await parseJsonBody(request, schema)
    if (parsed instanceof NextResponse) return parsed
    const { mandantId } = parsed.data

    const db = await getDB(process.env as unknown as CloudflareEnv)
    const user = await getBenutzerMitMitgliedschaft(db, session.id, mandantId)
    if (!user || userTokenVersion(user) !== session.tokenVersion) {
      return clearAuthCookie(apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet'))
    }
    const mitglied = user.mitgliedschaft
    // Kein Mitglied im Ziel-Team: wie ein unbekanntes Team behandeln
    if (!mitglied || mitglied.mandantId !== mandantId) {
      return apiErrorResponse(404, 'not_found', 'Team nicht gefunden')
    }
    if (mitglied.mandant.status !== 'aktiv') return apiErrorResponse(403, 'tenant_locked')

    await setLetzterMandant(db, user.id, mandantId)
    const token = await createToken({ id: user.id, email: user.email, mandantId }, session.tokenVersion)
    const response = NextResponse.json({
      success: true,
      data: { mandant: { id: mitglied.mandant.id, name: mitglied.mandant.name }, rolle: mitglied.rolle },
    })
    response.cookies.set(COOKIE_NAME, token, getAuthCookieOptions())
    return response
  } catch (error) {
    return serverError(error, 'POST /api/auth/team-wechseln')
  }
}
