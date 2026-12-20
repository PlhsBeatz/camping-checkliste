import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { requireIntegrationAuth } from '@/lib/integration-auth'
import { createBookingImportPending } from '@/lib/booking-db'
import { stripHtml } from '@/lib/booking-email-parser'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { apiErrorResponse } from '@/lib/api-error-response'

const importSchema = z.object({
  betreff: zText(1000).nullish().transform(legacyNull),
  subject: zText(1000).nullish().transform(legacyNull),
  absender: zText(500).nullish().transform(legacyNull),
  from: zText(500).nullish().transform(legacyNull),
  // E-Mail-Inhalte können groß sein (HTML-Mails), aber nicht beliebig
  inhalt: z.string().max(500_000).nullish().transform(legacyNull),
  text: z.string().max(500_000).nullish().transform(legacyNull),
  html: z.string().max(1_000_000).nullish().transform(legacyNull),
  message_id: zText(500).nullish().transform(legacyNull),
})


/** Webhook für weitergeleitete Buchungs-E-Mails (Integration-Token oder Apps Script). */
export async function POST(request: NextRequest) {
  try {
    // Modul aus: nichts speichern (keine Speicher-/KI-Kosten), wie beim E-Mail-Empfang
    const auth = await requireIntegrationAuth(request, { modul: 'buchungsimport' })
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, importSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const betreff = body.betreff ?? body.subject ?? ''
    const absender = body.absender ?? body.from ?? null
    const raw = body.inhalt ?? body.text ?? (body.html ? stripHtml(body.html) : '')
    if (!raw.trim()) {
      return apiErrorResponse(400, 'validation', 'Kein E-Mail-Inhalt')
    }

    const pending = await createBookingImportPending(db, auth.mandantId, {
      quelle: 'webhook',
      betreff,
      absender,
      inhalt_text: raw,
      message_id: body.message_id ?? null,
    })

    if (!pending) {
      return apiErrorResponse(500, 'internal', 'Import fehlgeschlagen')
    }

    return NextResponse.json({ success: true, data: { id: pending.id } })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/integrations/booking-import')
  }
}
