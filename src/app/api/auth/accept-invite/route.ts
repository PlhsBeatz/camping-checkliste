import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import {
  getInvitationByToken,
  acceptInvitation,
  createUser,
  getUserById,
  loescheKontoOhneMitgliedschaft,
} from '@/lib/db/users'
import {
  addMitgliedschaftFallsNeu,
  getMitgliedRolle,
  isMitreisenderVerknuepft,
  setLetzterMandant,
} from '@/lib/db/mitgliedschaften'
import { userTokenVersion } from '@/lib/db/token-version'
import { hashPassword, createToken, getSession, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'
import { logger } from '@/lib/logger'
import { z } from 'zod'
import { parseJsonBody, zEmail, zPassword } from '@/lib/api-handler'
import { apiErrorResponse } from '@/lib/api-error-response'

const acceptSchema = z.union([
  // Neues Konto
  z.object({
    token: z.string().trim().min(1, 'Pflichtfeld').max(200),
    email: zEmail,
    password: zPassword,
  }),
  // Bestehendes, angemeldetes Konto tritt dem Team bei (#405)
  z.object({
    token: z.string().trim().min(1, 'Pflichtfeld').max(200),
    bestehendesKonto: z.literal(true),
  }),
])

/** Angemeldeter Benutzer mit gültiger Token-Version – sonst null */
async function angemeldeterBenutzer(request: NextRequest, db: D1Database) {
  const session = await getSession(request)
  if (!session) return null
  const user = await getUserById(db, session.id)
  if (!user || userTokenVersion(user) !== session.tokenVersion) return null
  return { user, tokenVersion: session.tokenVersion }
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')
  if (!token) {
    return apiErrorResponse(400, 'validation', 'Token fehlt')
  }

  const env = process.env as unknown as CloudflareEnv
  const db = await getDB(env)
  const invitation = await getInvitationByToken(db, token)
  if (!invitation) {
    return apiErrorResponse(404, 'not_found', 'Einladung ungültig, abgelaufen oder bereits angenommen')
  }

  // Bereits angemeldet: Einladung mit diesem Konto annehmen statt neues Konto anlegen (#405)
  const angemeldet = await angemeldeterBenutzer(request, db)
  const bereitsMitglied = angemeldet
    ? (await getMitgliedRolle(db, invitation.mandant_id, angemeldet.user.id)) !== null
    : false

  return NextResponse.json({
    success: true,
    mitreisender_name: invitation.mitreisender_name,
    team_name: invitation.team_name,
    role: invitation.role,
    token,
    angemeldet_als: angemeldet?.user.email ?? null,
    bereits_mitglied: bereitsMitglied,
  })
}

export async function POST(request: NextRequest) {
  try {
    const parsed = await parseJsonBody(request, acceptSchema)
    if (parsed instanceof NextResponse) return parsed
    const body = parsed.data

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const invitation = await getInvitationByToken(db, body.token)
    if (!invitation) {
      return apiErrorResponse(404, 'not_found', 'Einladung ungültig, abgelaufen oder bereits angenommen')
    }

    // Mitreisender inzwischen anders verknüpft (z. B. „Das bin ich“): sauber ablehnen, bevor ein Konto entsteht
    if (await isMitreisenderVerknuepft(db, invitation.mandant_id, invitation.mitreisender_id)) {
      return apiErrorResponse(409, 'conflict', 'Dieser Mitreisende hat bereits einen zugeordneten Benutzer')
    }

    let userId: string
    let email: string
    let tokenVersion: number | undefined
    let neuesKonto = false
    if ('bestehendesKonto' in body) {
      const angemeldet = await angemeldeterBenutzer(request, db)
      if (!angemeldet) return apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet')
      // Schon Mitglied: Rolle nicht über eine Einladung ändern (Inhaber könnte sich sonst herabstufen)
      if ((await getMitgliedRolle(db, invitation.mandant_id, angemeldet.user.id)) !== null) {
        return apiErrorResponse(409, 'conflict', 'Sie sind bereits Mitglied dieses Teams')
      }
      userId = angemeldet.user.id
      email = angemeldet.user.email
      tokenVersion = angemeldet.tokenVersion
    } else {
      if (!isPasswordLongEnough(body.password)) {
        return apiErrorResponse(400, 'validation', `Token, E-Mail und Passwort (min. ${PASSWORD_MIN_LENGTH} Zeichen) erforderlich`)
      }
      const passwordHash = await hashPassword(body.password)
      const neu = await createUser(db, body.email, passwordHash)
      if (!neu) {
        return apiErrorResponse(409, 'conflict', 'Diese E-Mail hat bereits ein Konto – bitte anmelden und die Einladung dann annehmen')
      }
      userId = neu
      email = body.email
      neuesKonto = true
    }

    // Einladung zuerst atomar beanspruchen – zwei gleichzeitige Anfragen mit demselben Token
    // kommen sonst beide durch die Prüfung oben
    if (!(await acceptInvitation(db, invitation.mandant_id, invitation.id))) {
      // Kein Konto ohne Team zurücklassen
      if (neuesKonto) await loescheKontoOhneMitgliedschaft(db, userId)
      return apiErrorResponse(404, 'not_found', 'Einladung ungültig, abgelaufen oder bereits angenommen')
    }
    // Mitgliedschaft im einladenden Team (#402), nie eine bestehende überschreiben (#405)
    const neu = await addMitgliedschaftFallsNeu(db, {
      userId,
      mandantId: invitation.mandant_id,
      rolle: invitation.role,
      mitreisenderId: invitation.mitreisender_id,
    }).catch(() => false)
    if (!neu) {
      return apiErrorResponse(409, 'conflict', 'Einladung konnte nicht angenommen werden – bereits Mitglied oder Mitreisender vergeben')
    }
    // Neues Team ist ab jetzt das aktive (#405)
    await setLetzterMandant(db, userId, invitation.mandant_id)

    const jwt = await createToken({ id: userId, email, mandantId: invitation.mandant_id }, tokenVersion)

    const response = NextResponse.json({ success: true })
    response.cookies.set(COOKIE_NAME, jwt, getAuthCookieOptions())
    return response
  } catch (error) {
    logger.error('Accept invite error', error, { route: '/api/auth/accept-invite' })
    return apiErrorResponse(500, 'internal', 'Registrierung fehlgeschlagen')
  }
}
