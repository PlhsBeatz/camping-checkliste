import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import {
  getInvitationByToken,
  acceptInvitation,
  createUser,
  updateMitreisenderUserId,
} from '@/lib/db/users'
import { hashPassword, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'
import { logger } from '@/lib/logger'
import { z } from 'zod'
import { parseJsonBody, zEmail, zPassword } from '@/lib/api-handler'

const acceptSchema = z.object({
  token: z.string().trim().min(1, 'Pflichtfeld').max(200),
  email: zEmail,
  password: zPassword,
})

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')
  if (!token) {
    return NextResponse.json({ success: false, error: 'Token fehlt' }, { status: 400 })
  }

  const env = process.env as unknown as CloudflareEnv
  const db = await getDB(env)
  const invitation = await getInvitationByToken(db, token)
  if (!invitation) {
    return NextResponse.json(
      { success: false, error: 'Einladung ungültig oder bereits angenommen' },
      { status: 404 }
    )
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
      return NextResponse.json(
        { success: false, error: `Token, E-Mail und Passwort (min. ${PASSWORD_MIN_LENGTH} Zeichen) erforderlich` },
        { status: 400 }
      )
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const invitation = await getInvitationByToken(db, token)
    if (!invitation) {
      return NextResponse.json(
        { success: false, error: 'Einladung ungültig oder bereits angenommen' },
        { status: 404 }
      )
    }

    const passwordHash = await hashPassword(password)
    const userId = await createUser(
      db,
      email,
      passwordHash,
      invitation.role,
      invitation.mitreisender_id
    )
    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'E-Mail möglicherweise bereits vergeben' },
        { status: 400 }
      )
    }

    await updateMitreisenderUserId(db, invitation.mitreisender_id, userId)
    await acceptInvitation(db, invitation.id)

    const jwt = await createToken({
      id: userId,
      email: email,
      role: invitation.role,
      mitreisender_id: invitation.mitreisender_id
    })

    const response = NextResponse.json({ success: true })
    response.cookies.set(COOKIE_NAME, jwt, getAuthCookieOptions())
    return response
  } catch (error) {
    logger.error('Accept invite error', error, { route: '/api/auth/accept-invite' })
    return NextResponse.json(
      { success: false, error: 'Registrierung fehlgeschlagen' },
      { status: 500 }
    )
  }
}
