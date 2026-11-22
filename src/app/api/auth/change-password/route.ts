import { NextRequest, NextResponse } from 'next/server'
import { getSession, clearAuthCookie, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { bumpTokenVersion, userTokenVersion } from '@/lib/db/token-version'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getUserById, updateUserPassword, clearUserMustChangePassword } from '@/lib/db/users'
import { hashPassword, verifyPassword } from '@/lib/auth'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'
import { logger } from '@/lib/logger'
import { z } from 'zod'
import { parseJsonBody, zPassword } from '@/lib/api-handler'

const changePasswordSchema = z.object({
  currentPassword: zPassword.optional(),
  newPassword: zPassword,
})

/**
 * Eigenes Passwort ändern.
 * - Wenn must_change_password: nur newPassword nötig (erste Anmeldung nach Admin-Reset).
 * - Sonst: currentPassword + newPassword nötig.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getSession(request)
    if (!session) {
      return NextResponse.json(
        { success: false, error: 'Nicht angemeldet' },
        { status: 401 }
      )
    }

    const parsed = await parseJsonBody(request, changePasswordSchema)
    if (parsed instanceof NextResponse) return parsed
    const { currentPassword, newPassword } = parsed.data

    if (!isPasswordLongEnough(newPassword)) {
      return NextResponse.json(
        { success: false, error: `Neues Passwort (min. ${PASSWORD_MIN_LENGTH} Zeichen) erforderlich` },
        { status: 400 }
      )
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const user = await getUserById(db, session.id)
    if (!user || userTokenVersion(user) !== session.tokenVersion) {
      return clearAuthCookie(
        NextResponse.json({ success: false, error: 'Nicht angemeldet' }, { status: 401 })
      )
    }

    const mustChange = !!(user as { must_change_password?: number }).must_change_password

    if (!mustChange) {
      if (!currentPassword) {
        return NextResponse.json(
          { success: false, error: 'Aktuelles Passwort erforderlich' },
          { status: 400 }
        )
      }
      const valid = await verifyPassword(currentPassword, user.password_hash)
      if (!valid) {
        return NextResponse.json(
          { success: false, error: 'Aktuelles Passwort ist falsch' },
          { status: 400 }
        )
      }
    }

    const passwordHash = await hashPassword(newPassword)
    const ok = await updateUserPassword(db, session.id, passwordHash, false)
    if (!ok) {
      return NextResponse.json(
        { success: false, error: 'Passwort konnte nicht geändert werden' },
        { status: 500 }
      )
    }
    await clearUserMustChangePassword(db, session.id)

    // Alle anderen Sitzungen abmelden; dieses Gerät bekommt ein frisches Token
    const newVersion = await bumpTokenVersion(db, session.id)
    const token = await createToken(
      { id: user.id, email: user.email, role: user.role, mitreisender_id: user.mitreisender_id },
      newVersion
    )
    const response = NextResponse.json({ success: true })
    response.cookies.set(COOKIE_NAME, token, getAuthCookieOptions())
    return response
  } catch (error) {
    logger.error('Change password error', error, { route: '/api/auth/change-password' })
    return NextResponse.json(
      { success: false, error: 'Fehler beim Ändern des Passworts' },
      { status: 500 }
    )
  }
}
