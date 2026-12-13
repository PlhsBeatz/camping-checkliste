import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import {
  getInvitationByToken,
  acceptInvitation,
  createUser,
  updateMitreisenderUserId,
} from '@/lib/db/users'
import { addMitgliedschaft } from '@/lib/db/mitgliedschaften'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'
import { hashPassword, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'
import { logger } from '@/lib/logger'
import { z } from 'zod'
import { parseJsonBody, zEmail, zPassword } from '@/lib/api-handler'
import { apiErrorResponse } from '@/lib/api-error-response'

const acceptSchema = z.object({
  token: z.string().trim().min(1, 'Pflichtfeld').max(200),
  email: zEmail,
  password: zPassword,
})

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')
  if (!token) {
    return apiErrorResponse(400, 'validation', 'Token fehlt')
  }

  const env = process.env as unknown as CloudflareEnv
  const db = await getDB(env)
  const invitation = await getInvitationByToken(db, token)
  if (!invitation) {
    return apiErrorResponse(404, 'not_found', 'Einladung ungültig oder bereits angenommen')
  }

  return NextResponse.json({
    success: true,
    mitreisender_name: invitation.mitreisender_name,
    role: invitation.role,
    token
  })
}

export async function POST(request: NextRequest) {
  try {
    const parsed = await parseJsonBody(request, acceptSchema)
    if (parsed instanceof NextResponse) return parsed
    const { token, email, password } = parsed.data

    if (!isPasswordLongEnough(password)) {
      return apiErrorResponse(400, 'validation', `Token, E-Mail und Passwort (min. ${PASSWORD_MIN_LENGTH} Zeichen) erforderlich`)
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const invitation = await getInvitationByToken(db, token)
    if (!invitation) {
      return apiErrorResponse(404, 'not_found', 'Einladung ungültig oder bereits angenommen')
    }

    const passwordHash = await hashPassword(password)
    const imBestand = invitation.mandant_id === BESTAND_MANDANT_ID
    const userId = await createUser(
      db,
      email,
      passwordHash,
      invitation.role,
      imBestand ? invitation.mitreisender_id : null
    )
    if (!userId) {
      return apiErrorResponse(400, 'conflict', 'E-Mail möglicherweise bereits vergeben')
    }

    // Mitgliedschaft im einladenden Team (#402); Alt-Spalte mitreisende.user_id nur im Bestands-Team
    await addMitgliedschaft(db, {
      userId,
      mandantId: invitation.mandant_id,
      rolle: invitation.role,
      mitreisenderId: invitation.mitreisender_id,
    })
    if (imBestand) {
      await updateMitreisenderUserId(db, invitation.mandant_id, invitation.mitreisender_id, userId)
    }
    await acceptInvitation(db, invitation.mandant_id, invitation.id)

    const jwt = await createToken({ id: userId, email, mandantId: invitation.mandant_id })

    const response = NextResponse.json({ success: true })
    response.cookies.set(COOKIE_NAME, jwt, getAuthCookieOptions())
    return response
  } catch (error) {
    logger.error('Accept invite error', error, { route: '/api/auth/accept-invite' })
    return apiErrorResponse(500, 'internal', 'Registrierung fehlgeschlagen')
  }
}
