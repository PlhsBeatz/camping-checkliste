import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { apiErrorResponse, parseJsonBody, zPassword, zRequiredText } from '@/lib/api-handler'
import { hashPassword } from '@/lib/auth'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { istPasswortTokenGueltig, loesePasswortTokenEin } from '@/lib/db/passwort-link'
import { logger } from '@/lib/logger'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH_MESSAGE } from '@/lib/password-policy'

const schema = z.object({ token: zRequiredText(200), password: zPassword })

/** Neues Passwort über den Link setzen (#535); danach meldet man sich damit an */
export async function POST(request: NextRequest) {
  try {
    const parsed = await parseJsonBody(request, schema)
    if (parsed instanceof NextResponse) return parsed
    const { token, password } = parsed.data
    if (!isPasswordLongEnough(password)) return apiErrorResponse(400, 'validation', PASSWORD_MIN_LENGTH_MESSAGE)

    const db = await getDB(process.env as unknown as CloudflareEnv)
    // Erst prüfen, dann hashen: PBKDF2 ist im Worker teuer
    const ok =
      (await istPasswortTokenGueltig(db, token)) && (await loesePasswortTokenEin(db, token, await hashPassword(password)))
    if (!ok) return apiErrorResponse(404, 'not_found', 'Link abgelaufen oder schon benutzt')
    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Passwort-Link einlösen fehlgeschlagen', error, { route: '/api/auth/passwort-link/einloesen' })
    return apiErrorResponse(500, 'internal')
  }
}
