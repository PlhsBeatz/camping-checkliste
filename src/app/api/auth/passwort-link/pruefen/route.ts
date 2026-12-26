import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { apiErrorResponse, parseJsonBody, zRequiredText } from '@/lib/api-handler'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { istPasswortTokenGueltig } from '@/lib/db/passwort-link'
import { logger } from '@/lib/logger'

const schema = z.object({ token: zRequiredText(200) })

/** Gilt der Link noch? (#535) POST statt GET, damit das Token nicht in der URL und damit in Logs steht */
export async function POST(request: NextRequest) {
  try {
    const parsed = await parseJsonBody(request, schema)
    if (parsed instanceof NextResponse) return parsed
    const db = await getDB(process.env as unknown as CloudflareEnv)
    return NextResponse.json({ success: true, data: { gueltig: await istPasswortTokenGueltig(db, parsed.data.token) } })
  } catch (error) {
    logger.error('Passwort-Link prüfen fehlgeschlagen', error, { route: '/api/auth/passwort-link/pruefen' })
    return apiErrorResponse(500, 'internal')
  }
}
