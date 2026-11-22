import { NextRequest, NextResponse } from 'next/server'
import { getCampingStaysForVacation } from '@/lib/db/campingplaetze'
import { getDB, getCampingPhotosR2, type CloudflareEnv } from '@/lib/db/client'
import { getVacations } from '@/lib/db/vacations'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import {
  confirmBookingImport,
  countPendingBookingImports,
  createBookingImportPending,
  dismissBookingImport,
  getBookingImportPending,
  listPendingBookingImports,
} from '@/lib/booking-db'
import { parseBookingEmail, mergeParsedFields } from '@/lib/booking-email-parser'
import { enrichParsedBookingAmounts } from '@/lib/booking-amount-extract'
import { suggestStayMatch } from '@/lib/booking-stay-matcher'
import { extractBookingPdfTextsFromRaw } from '@/lib/booking-email-pdf'
import { analyzeBookingWithOpenRouter, buildBookingAiStayContext } from '@/lib/booking-ai-analyze'
import { OPENROUTER_DEFAULT_MODEL } from '@/lib/ai/openrouter-client'
import type { ParsedBookingFields } from '@/lib/booking-types'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zCampingStayEmailTyp, zNullableDate, zStayBookingFields } from '@/lib/api-schemas'

const actionSchema = z.object({
  action: zText(50).nullish().transform(legacyNull),
  betreff: zText(1000).nullish().transform(legacyNull),
  inhalt: z.string().max(500_000).nullish().transform(legacyNull),
  pending_id: zOptId.nullish().transform(legacyNull),
  urlaub_id: zOptId.nullish().transform(legacyNull),
  stay_id: zOptId.nullish(),
  campingplatz_id: zOptId.nullish(),
  start_datum: zNullableDate,
  end_datum: zNullableDate,
  email_typ: zCampingStayEmailTyp.nullish().transform(legacyNull),
  booking: zStayBookingFields.nullish().transform(legacyNull),
  buchung_abreise_extra_tag: z.boolean().nullish().transform(legacyNull),
  buchung_end_datum: zNullableDate,
})


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const countOnly = searchParams.get('count') === '1'

    if (countOnly) {
      const count = await countPendingBookingImports(db)
      return NextResponse.json({ success: true, data: { count } })
    }

    if (id) {
      const pending = await getBookingImportPending(db, id)
      if (!pending) {
        return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
      }
      const storedParsed: ParsedBookingFields | null = pending.parsed_fields_json
        ? (JSON.parse(pending.parsed_fields_json) as ParsedBookingFields)
        : null
      const freshParsed = parseBookingEmail(
        pending.inhalt_text ?? '',
        pending.betreff ?? ''
      )
      const parsed = mergeParsedFields(storedParsed, freshParsed)
      const suggestion = await suggestStayMatch(db, parsed, {
        betreff: pending.betreff,
        absender: pending.absender,
      })
      const vacations = await getVacations(db)
      const stays =
        suggestion?.urlaub_id != null
          ? await getCampingStaysForVacation(db, suggestion.urlaub_id)
          : []
      return NextResponse.json({
        success: true,
        data: { pending, parsed, suggestion, vacations, stays },
      })
    }

    const count = await countPendingBookingImports(db)
    const list = await listPendingBookingImports(db)
    return NextResponse.json({ success: true, data: { count, list } })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/booking-import')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, actionSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    if (body.action === 'dismiss' && body.pending_id) {
      const ok = await dismissBookingImport(db, body.pending_id)
      return NextResponse.json({ success: ok })
    }

    if (body.action === 'confirm' && body.pending_id && body.urlaub_id && body.booking) {
      const result = await confirmBookingImport(db, {
        pending_id: body.pending_id,
        urlaub_id: body.urlaub_id,
        stay_id: body.stay_id,
        campingplatz_id: body.campingplatz_id,
        start_datum: body.start_datum,
        end_datum: body.end_datum,
        email_typ: body.email_typ,
        booking: body.booking,
        buchung_abreise_extra_tag: body.buchung_abreise_extra_tag,
        buchung_end_datum: body.buchung_end_datum,
      })
      if (!result) {
        return NextResponse.json(
          { success: false, error: 'Import konnte nicht bestätigt werden' },
          { status: 400 }
        )
      }
      return NextResponse.json({ success: true, data: result })
    }

    if (body.action === 'analyze-ai') {
      const apiKey = env.OPENROUTER_API_KEY?.trim()
      if (!apiKey) {
        return NextResponse.json(
          { success: false, error: 'OPENROUTER_API_KEY ist nicht konfiguriert' },
          { status: 503 }
        )
      }

      if (!body.pending_id && !body.inhalt?.trim()) {
        return NextResponse.json(
          { success: false, error: 'Kein Import oder E-Mail-Text für KI-Analyse' },
          { status: 400 }
        )
      }

      let betreff = body.betreff ?? ''
      let emailText = body.inhalt ?? ''
      let absender: string | null = null
      let pdfExtract = { included: [] as Awaited<ReturnType<typeof extractBookingPdfTextsFromRaw>>['included'], skipped: [] as Awaited<ReturnType<typeof extractBookingPdfTextsFromRaw>>['skipped'] }

      if (body.pending_id) {
        const pending = await getBookingImportPending(db, body.pending_id)
        if (!pending) {
          return NextResponse.json({ success: false, error: 'Import nicht gefunden' }, { status: 404 })
        }
        betreff = pending.betreff ?? betreff
        emailText = pending.inhalt_text ?? emailText
        absender = pending.absender

        if (pending.r2_object_key) {
          const bucket = await getCampingPhotosR2(env)
          if (bucket) {
            const obj = await bucket.get(pending.r2_object_key)
            if (obj) {
              pdfExtract = await extractBookingPdfTextsFromRaw(await obj.arrayBuffer())
            }
          }
        }
      }

      const ruleParsed = parseBookingEmail(emailText, betreff)
      const stayContext = await buildBookingAiStayContext(db)
      const aiParsed = await analyzeBookingWithOpenRouter(apiKey, {
        betreff,
        emailText,
        pdfFiles: pdfExtract.included,
        stayContext,
      })
      const parsed = enrichParsedBookingAmounts(mergeParsedFields(ruleParsed, aiParsed), {
        subject: betreff,
        text: emailText,
      })
      const suggestion = await suggestStayMatch(db, parsed, {
        betreff,
        absender,
      })
      const vacations = await getVacations(db)
      const stays =
        suggestion?.urlaub_id != null
          ? await getCampingStaysForVacation(db, suggestion.urlaub_id)
          : []

      return NextResponse.json({
        success: true,
        data: {
          parsed,
          suggestion,
          vacations,
          stays,
          ai_meta: {
            pdfs_used: pdfExtract.included.map((p) => p.filename),
            pdfs_skipped: pdfExtract.skipped,
            model: OPENROUTER_DEFAULT_MODEL,
          },
        },
      })
    }

    if (body.action === 'analyze' && body.inhalt) {
      const parsed = parseBookingEmail(body.inhalt, body.betreff ?? '')
      const suggestion = await suggestStayMatch(db, parsed, {
        betreff: body.betreff,
      })
      return NextResponse.json({ success: true, data: { parsed, suggestion } })
    }

    if (body.inhalt) {
      const pending = await createBookingImportPending(db, {
        quelle: 'paste',
        betreff: body.betreff ?? null,
        inhalt_text: body.inhalt,
      })
      if (!pending) {
        return NextResponse.json(
          { success: false, error: 'Import konnte nicht angelegt werden' },
          { status: 500 }
        )
      }
      const storedParsed: ParsedBookingFields | null = pending.parsed_fields_json
        ? (JSON.parse(pending.parsed_fields_json) as ParsedBookingFields)
        : null
      const freshParsed = parseBookingEmail(
        pending.inhalt_text ?? '',
        pending.betreff ?? ''
      )
      const parsed = mergeParsedFields(storedParsed, freshParsed)
      const suggestion = await suggestStayMatch(db, parsed, {
        betreff: pending.betreff,
        absender: pending.absender,
      })
      return NextResponse.json({ success: true, data: { pending, parsed, suggestion } })
    }

    return NextResponse.json(
      { success: false, error: 'Ungültige Anfrage' },
      { status: 400 }
    )
  } catch (error: unknown) {
    return serverError(error, 'POST /api/booking-import')
  }
}
