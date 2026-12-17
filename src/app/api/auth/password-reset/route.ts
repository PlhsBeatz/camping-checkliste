import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getUserById, updateUserPassword } from '@/lib/db/users'
import { getMitgliedRolle, hatMitgliedschaftAusserhalb } from '@/lib/db/mitgliedschaften'
import { hashPassword } from '@/lib/auth'
import { canManageUserWithRole } from '@/lib/faehigkeiten'
import { isPasswordLongEnough } from '@/lib/password-policy'
import { bumpTokenVersion } from '@/lib/db/token-version'
import { ApiError, withAuth, zId, zPassword } from '@/lib/api-handler'

/** Zufälliges sicheres Passwort (12 Zeichen, Buchstaben + Ziffern) */
function generateTemporaryPassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

const resetSchema = z.object({
  userId: zId,
  /** Optional: fest vorgegebenes Passwort; sonst wird ein temporäres erzeugt */
  newPassword: zPassword.optional(),
})

// Rolle aus der DB (userContext), nicht aus dem JWT
export const POST = withAuth(
  async ({ db, body, userContext }) => {
    const { userId, newPassword } = body

    // Nur Mitglieder des eigenen Teams; fremde Benutzer wie unbekannt (404)
    const targetRole = await getMitgliedRolle(db, userContext.mandantId, userId)
    const targetUser = targetRole ? await getUserById(db, userId) : null
    if (!targetRole || !targetUser) {
      throw new ApiError(404, 'not_found', 'Benutzer nicht gefunden')
    }
    // Sonst könnte ein Admin über das temporäre Passwort Inhaber werden
    if (!canManageUserWithRole(userContext, targetRole)) {
      throw new ApiError(403, 'forbidden', 'Nur Inhaber können das Passwort eines Inhabers zurücksetzen')
    }
    // Konto auch in einem anderen Team (#405): Ein Admin dieses Teams darf es nicht übernehmen –
    // über das temporäre Passwort käme er sonst an die Daten (und Rechte) des anderen Teams
    if (await hatMitgliedschaftAusserhalb(db, userContext.mandantId, userId)) {
      throw new ApiError(
        409,
        'conflict',
        'Dieses Konto gehört auch zu einem anderen Team – das Passwort kann nur die Person selbst ändern'
      )
    }


    const temporaryPassword = isPasswordLongEnough(newPassword)
      ? newPassword
      : generateTemporaryPassword()

    const passwordHash = await hashPassword(temporaryPassword)
    const ok = await updateUserPassword(db, userId, passwordHash, true)
    if (!ok) {
      throw new Error('updateUserPassword fehlgeschlagen')
    }
    // Bestehende Sitzungen des Users beenden (z. B. verlorenes Gerät)
    await bumpTokenVersion(db, userId)

    if (isPasswordLongEnough(newPassword)) {
      return NextResponse.json({ success: true })
    }
    return NextResponse.json({
      success: true,
      temporaryPassword,
      email: targetUser.email,
    })
  },
  { route: 'POST /api/auth/password-reset', schema: resetSchema, role: 'admin' }
)
