import { NextResponse } from 'next/server'
import { getCampingStaysForVacation } from '@/lib/db/campingplaetze'
import { getTeamR2 } from '@/lib/db/client'
import { getVacations } from '@/lib/db/vacations'
import {
  confirmBookingImport,
  countPendingBookingImports,
  createBookingImportPending,
  dismissBookingImport,
  getBookingImportPending,
  listPendingBookingImports,
} from '@/lib/booking-db'
import { parseBookingEmail, mergeParsedFields, prepareBookingText, stripHtml } from '@/lib/booking-email-parser'
import { enrichParsedBookingAmounts } from '@/lib/booking-amount-extract'
import { suggestStayMatch } from '@/lib/booking-stay-matcher'
import { extractBookingPdfTextsFromRaw } from '@/lib/booking-email-pdf'
import { BOOKING_EML_MAX_KI_BYTES, extractEmailBodies } from '@/lib/booking-email-extract'
import { analyzeBookingWithOpenRouter, buildBookingAiStayContext } from '@/lib/booking-ai-analyze'
import { OPENROUTER_DEFAULT_MODEL } from '@/lib/ai/openrouter-client'
import type { ParsedBookingFields } from '@/lib/booking-types'
import { ApiError, legacyNull, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { requireManageBookingImports } from '@/lib/api-auth'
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

const getQuery = z.object({
  id: zOptId.optional(),
  count: z.string().max(10).optional(),
})

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const id = query.id
    const countOnly = query.count === '1'

    if (countOnly) {
      const count = await countPendingBookingImports(db, tenant.id)
      return NextResponse.json({ success: true, data: { count } })
    }

    if (id) {
      const pending = await getBookingImportPending(db, tenant.id, id)
      if (!pending) throw new ApiError(404, 'not_found', 'Nicht gefunden')
      const storedParsed: ParsedBookingFields | null = pending.parsed_fields_json
        ? (JSON.parse(pending.parsed_fields_json) as ParsedBookingFields)
        : null
      const freshParsed = parseBookingEmail(
        pending.inhalt_text ?? '',
        pending.betreff ?? ''
      )
      const parsed = mergeParsedFields(storedParsed, freshParsed)
      const suggestion = await suggestStayMatch(db, tenant.id, parsed, {
        betreff: pending.betreff,
        absender: pending.absender,
      })
      const vacations = await getVacations(db, tenant.id)
      const stays =
        suggestion?.urlaub_id != null
          ? await getCampingStaysForVacation(db, tenant.id, suggestion.urlaub_id)
          : []
      return NextResponse.json({
        success: true,
        data: { pending, parsed, suggestion, vacations, stays },
      })
    }

    const count = await countPendingBookingImports(db, tenant.id)
    const list = await listPendingBookingImports(db, tenant.id)
    return NextResponse.json({ success: true, data: { count, list } })
  },
  { modul: 'buchungsimport', route: 'GET /api/booking-import', query: getQuery, permission: requireManageBookingImports }
)

export const POST = withAuth(
  async ({ db, env, body, tenant }) => {

    if (body.action === 'dismiss' && body.pending_id) {
      const ok = await dismissBookingImport(db, tenant.id, body.pending_id)
      if (!ok) throw new ApiError(404, 'not_found', 'Import nicht gefunden')
      return NextResponse.json({ success: true })
    }

    if (body.action === 'confirm' && body.pending_id && body.urlaub_id && body.booking) {
      const result = await confirmBookingImport(db, tenant.id, {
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
        return apiErrorResponse(400, 'validation', 'Import konnte nicht bestätigt werden')
      }
      return NextResponse.json({ success: true, data: result })
    }

    if (body.action === 'analyze-ai') {
      const apiKey = env.OPENROUTER_API_KEY?.trim()
      if (!apiKey) {
        return apiErrorResponse(503, 'not_configured', 'OPENROUTER_API_KEY ist nicht konfiguriert')
      }

      if (!body.pending_id && !body.inhalt?.trim()) {
        return apiErrorResponse(400, 'validation', 'Kein Import oder E-Mail-Text für KI-Analyse')
      }

      let betreff = body.betreff ?? ''
      let emailText = body.inhalt ?? ''
      let absender: string | null = null
      let pdfExtract = { included: [] as Awaited<ReturnType<typeof extractBookingPdfTextsFromRaw>>['included'], skipped: [] as Awaited<ReturnType<typeof extractBookingPdfTextsFromRaw>>['skipped'] }

      if (body.pending_id) {
        const pending = await getBookingImportPending(db, tenant.id, body.pending_id)
        if (!pending) throw new ApiError(404, 'not_found', 'Import nicht gefunden')
        betreff = pending.betreff ?? betreff
        emailText = pending.inhalt_text ?? emailText
        absender = pending.absender

        if (pending.r2_object_key) {
          const bucket = await getTeamR2(env, tenant.id)
          if (bucket) {
            const obj = await bucket.get(pending.r2_object_key)
            if (obj && obj.size > BOOKING_EML_MAX_KI_BYTES) {
              pdfExtract.skipped.push({ filename: 'E-Mail', reason: 'Original zu groß für die KI-Analyse' })
            } else if (obj) {
              const raw = await obj.arrayBuffer()
              // Auswertung beim Empfang abgebrochen (#201): Text jetzt aus dem Original holen
              if (pending.inhalt_text == null) {
                const { text, html } = await extractEmailBodies(raw, betreff)
                emailText = prepareBookingText(text || stripHtml(html), betreff)
              }
              pdfExtract = await extractBookingPdfTextsFromRaw(raw)
            }
          }
        }
      }

      const ruleParsed = parseBookingEmail(emailText, betreff)
      const stayContext = await buildBookingAiStayContext(db, tenant.id)
      const aiParsed = await analyzeBookingWithOpenRouter(apiKey, tenant.id, {
        betreff,
        emailText,
        pdfFiles: pdfExtract.included,
        stayContext,
      })
      const parsed = enrichParsedBookingAmounts(mergeParsedFields(ruleParsed, aiParsed), {
        subject: betreff,
        text: emailText,
      })
      const suggestion = await suggestStayMatch(db, tenant.id, parsed, {
        betreff,
        absender,
      })
      const vacations = await getVacations(db, tenant.id)
      const stays =
        suggestion?.urlaub_id != null
          ? await getCampingStaysForVacation(db, tenant.id, suggestion.urlaub_id)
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
      const suggestion = await suggestStayMatch(db, tenant.id, parsed, {
        betreff: body.betreff,
      })
      return NextResponse.json({ success: true, data: { parsed, suggestion } })
    }

    if (body.inhalt) {
      const pending = await createBookingImportPending(db, tenant.id, {
        quelle: 'paste',
        betreff: body.betreff ?? null,
        inhalt_text: body.inhalt,
      })
      if (!pending) {
        return apiErrorResponse(500, 'internal', 'Import konnte nicht angelegt werden')
      }
      const storedParsed: ParsedBookingFields | null = pending.parsed_fields_json
        ? (JSON.parse(pending.parsed_fields_json) as ParsedBookingFields)
        : null
      const freshParsed = parseBookingEmail(
        pending.inhalt_text ?? '',
        pending.betreff ?? ''
      )
      const parsed = mergeParsedFields(storedParsed, freshParsed)
      const suggestion = await suggestStayMatch(db, tenant.id, parsed, {
        betreff: pending.betreff,
        absender: pending.absender,
      })
      return NextResponse.json({ success: true, data: { pending, parsed, suggestion } })
    }

    return apiErrorResponse(400, 'validation', 'Ungültige Anfrage')
  },
  { modul: 'buchungsimport', route: 'POST /api/booking-import', schema: actionSchema, permission: requireManageBookingImports }
)
