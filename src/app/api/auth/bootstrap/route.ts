import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getUsersCount, createUser } from '@/lib/db/users'
import { hashPassword, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'
import { logger } from '@/lib/logger'
import type { UserRole } from '@/lib/user-roles'
import { z } from 'zod'
import { parseJsonBody, zEmail, zPassword } from '@/lib/api-handler'

const bootstrapSchema = z.object({ email: zEmail, password: zPassword })

const ERSTER_BENUTZER_ROLLE: UserRole = 'system_admin'

/**
 * Bootstrap: Erstellt den ersten Benutzer als System-Admin, wenn noch keine User existieren.
 * Nur der System-Admin hat Zugriff auf Systemfunktionen (z. B. Datensicherung/Import) –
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
      return NextResponse.json(
        { success: false, error: 'Bootstrap bereits durchgeführt. Es existieren bereits Benutzer.' },
        { status: 400 }
      )
    }

    const parsed = await parseJsonBody(request, bootstrapSchema)
    if (parsed instanceof NextResponse) return parsed
    const { email, password } = parsed.data

    if (!isPasswordLongEnough(password)) {
      return NextResponse.json(
        { success: false, error: `E-Mail und Passwort (min. ${PASSWORD_MIN_LENGTH} Zeichen) erforderlich` },
        { status: 400 }
      )
    }

    const userId = await createUser(db, email, await hashPassword(password), ERSTER_BENUTZER_ROLLE, null)
    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Benutzer konnte nicht erstellt werden' },
        { status: 500 }
      )
    }

    const jwt = await createToken({
      id: userId,
      email,
      role: ERSTER_BENUTZER_ROLLE,
      mitreisender_id: null
    })

    const response = NextResponse.json({ success: true, message: 'Admin erstellt' })
    response.cookies.set(COOKIE_NAME, jwt, getAuthCookieOptions())
    return response
  } catch (error) {
    logger.error('Bootstrap error', error, { route: '/api/auth/bootstrap' })
    return NextResponse.json(
      { success: false, error: 'Bootstrap fehlgeschlagen' },
      { status: 500 }
    )
  }
}
