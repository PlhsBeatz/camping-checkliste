import { NextResponse } from 'next/server'
import {
  buildTempPromotePrefill,
  fetchTempPromoteSamples,
} from '@/lib/temp-promote-prefill'
import { withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const prefillQuery = z.object({ was: zText(300).optional(), kategorie_id: zOptId.optional() })

export const GET = withAuth(
  async ({ db, query }) => {
    const was = query.was ?? ''
    const kategorieId = query.kategorie_id ?? ''
    if (!was || !kategorieId) {
      return NextResponse.json(
        { success: false, error: 'was und kategorie_id erforderlich' },
        { status: 400 }
      )
    }

    const samples = await fetchTempPromoteSamples(db, was, kategorieId)
    const prefill = buildTempPromotePrefill(was, samples)

    return NextResponse.json({
      success: true,
      data: {
        form: {
          was: prefill.form.was,
          kategorie_id: prefill.form.kategorie_id,
          transport_id: prefill.form.transport_id,
          einzelgewicht: prefill.form.einzelgewicht,
          standard_anzahl: prefill.form.standard_anzahl,
        },
        hints: prefill.hints,
        sampleCount: prefill.sampleCount,
      },
    })
  },
  { route: 'GET /api/suggestions/temp-promote-prefill', query: prefillQuery }
)
