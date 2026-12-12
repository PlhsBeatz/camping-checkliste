import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getUsersCount, createUser } from '@/lib/db/users'
import { hashPassword, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'
import { logger } from '@/lib/logger'
import { OWNER_ROLE } from '@/lib/user-roles'
import { addMitgliedschaft } from '@/lib/db/mitgliedschaften'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'
import { z } from 'zod'
import { parseJsonBody, zEmail, zPassword } from '@/lib/api-handler'
import { apiErrorResponse } from '@/lib/api-error-response'

const bootstrapSchema = z.object({ email: zEmail, password: zPassword })

const ERSTER_BENUTZER_ROLLE = OWNER_ROLE

/**
 * Bootstrap: Erstellt den ersten Benutzer als Inhaber des Bestands-Teams, wenn noch keine User
 * existieren. Nur der Inhaber hat Zugriff auf Systemfunktionen (z. B. Datensicherung/Import) –
 * ohne ihn wäre eine frische Umgebung (z. B. Staging) nicht vollständig verwaltbar.
 * Body: { email, password }
 * Ist gesperrt, sobald mindestens ein Benutzer existiert.
 */
export async function POST(request: NextRequest) {
  try {
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const count = await getUsersCount(db)
    if (count > 0) {
      return apiErrorResponse(400, 'conflict', 'Bootstrap bereits durchgeführt. Es existieren bereits Benutzer.')
    }

    const parsed = await parseJsonBody(request, bootstrapSchema)
    if (parsed instanceof NextResponse) return parsed
    const { email, password } = parsed.data

    if (!isPasswordLongEnough(password)) {
      return apiErrorResponse(400, 'validation', `E-Mail und Passwort (min. ${PASSWORD_MIN_LENGTH} Zeichen) erforderlich`)
    }

    const userId = await createUser(db, email, await hashPassword(password), ERSTER_BENUTZER_ROLLE, null)
    if (!userId) {
      return apiErrorResponse(500, 'internal', 'Benutzer konnte nicht erstellt werden')
    }
    await addMitgliedschaft(db, {
      userId,
      mandantId: BESTAND_MANDANT_ID,
      rolle: ERSTER_BENUTZER_ROLLE,
      mitreisenderId: null,
    })

    const jwt = await createToken({ id: userId, email, mandantId: BESTAND_MANDANT_ID })

    const response = NextResponse.json({ success: true, message: 'Admin erstellt' })
    response.cookies.set(COOKIE_NAME, jwt, getAuthCookieOptions())
    return response
  } catch (error) {
    logger.error('Bootstrap error', error, { route: '/api/auth/bootstrap' })
    return apiErrorResponse(500, 'internal', 'Bootstrap fehlgeschlagen')
  }
}
