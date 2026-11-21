import { NextRequest, NextResponse } from 'next/server'
import { getDB, getUsersCount, createUser, CloudflareEnv } from '@/lib/db'
import { hashPassword, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'
import { logger } from '@/lib/logger'

/**
 * Bootstrap: Erstellt den ersten Admin, wenn noch keine User existieren.
 * Body: { email, password }
 * Sollte nach dem ersten Aufruf deaktiviert oder geschützt werden.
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

    const body = (await request.json()) as { email?: string; password?: string }
    const email = body.email?.trim()
    const password = body.password

    if (!email || !isPasswordLongEnough(password)) {
      return NextResponse.json(
        { success: false, error: `E-Mail und Passwort (min. ${PASSWORD_MIN_LENGTH} Zeichen) erforderlich` },
        { status: 400 }
      )
    }

    const userId = await createUser(db, email, await hashPassword(password), 'admin', null)
    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Benutzer konnte nicht erstellt werden' },
        { status: 500 }
      )
    }

    const jwt = await createToken({
      id: userId,
      email,
      role: 'admin',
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
