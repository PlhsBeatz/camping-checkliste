import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { apiErrorResponse, parseJsonBody, zEmail } from '@/lib/api-handler'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { logger } from '@/lib/logger'
import { mailMitLinkMoeglich } from '@/lib/mail/app-url'
import { bearbeitePasswortAnforderung } from '@/lib/passwort-link'
import { zaehlePasswortAnforderung } from '@/lib/passwort-link-rate-limit'
import { runInBackground } from '@/lib/wait-until'

const schema = z.object({ email: zEmail })

/**
 * Link zum Zurücksetzen anfordern (#535). Die Antwort ist immer gleich; Kontosuche und Versand laufen
 * im Hintergrund, damit auch die Antwortzeit nicht verrät, ob es die Adresse gibt.
 */
export async function POST(request: NextRequest) {
  try {
    const parsed = await parseJsonBody(request, schema)
    if (parsed instanceof NextResponse) return parsed
    const { email } = parsed.data

    const env = process.env as unknown as CloudflareEnv
    if (!mailMitLinkMoeglich(env)) return apiErrorResponse(503, 'not_configured')

    const db = await getDB(env)
    const warten = await zaehlePasswortAnforderung(db, request, email, Math.floor(Date.now() / 1000))
    if (warten > 0) {
      return apiErrorResponse(429, 'too_many_attempts', 'Zu viele Anforderungen', undefined, {
        headers: { 'Retry-After': String(warten) },
      })
    }

    await runInBackground(bearbeitePasswortAnforderung(db, env, email))
    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Passwort-Link anfordern fehlgeschlagen', error, { route: '/api/auth/passwort-link/anfordern' })
    return apiErrorResponse(500, 'internal')
  }
}
