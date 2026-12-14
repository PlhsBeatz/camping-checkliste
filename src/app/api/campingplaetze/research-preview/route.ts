import { NextResponse } from 'next/server'
import { researchDraftGaps } from '@/lib/platzplan-research'
import { legacyNull, withAuth, zText } from '@/lib/api-handler'
import { z } from 'zod'

const previewSchema = z.object({
  name: zText(300).nullish().transform(legacyNull),
  webseite: zText(2000).nullish(),
  adresse: zText(500).nullish(),
  oeffnungszeiten: zText(2000).nullish(),
  platzplan_url: zText(2000).nullish(),
  platzplan_url_vorlage: zText(2000).nullish(),
})

export const POST = withAuth(
  async ({ env, body, tenant }) => {
    const name = body.name?.trim() ?? ''
    if (!name && !body.webseite?.trim()) {
      return NextResponse.json(
        { success: false, error: 'name oder webseite ist erforderlich' },
        { status: 400 }
      )
    }

    const result = await researchDraftGaps(
      {
        name,
        webseite: body.webseite ?? null,
        adresse: body.adresse ?? null,
        oeffnungszeiten: body.oeffnungszeiten ?? null,
        platzplan_url: body.platzplan_url ?? null,
        platzplan_url_vorlage: body.platzplan_url_vorlage ?? null,
      },
      { apiKey: env.OPENROUTER_API_KEY?.trim() ?? null, maxPages: 8, mandantId: tenant.id }
    )

    return NextResponse.json({ success: true, data: result })
  },
  { route: 'POST /api/campingplaetze/research-preview', role: 'admin', schema: previewSchema }
)
