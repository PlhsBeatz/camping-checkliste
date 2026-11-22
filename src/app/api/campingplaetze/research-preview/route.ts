import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { researchDraftGaps } from '@/lib/platzplan-research'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'

const previewSchema = z.object({
  name: zText(300).nullish().transform(legacyNull),
  webseite: zText(2000).nullish(),
  adresse: zText(500).nullish(),
  oeffnungszeiten: zText(2000).nullish(),
  platzplan_url: zText(2000).nullish(),
  platzplan_url_vorlage: zText(2000).nullish(),
})


export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const parsedBody = await parseJsonBody(request, previewSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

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
      { apiKey: process.env.OPENROUTER_API_KEY?.trim() ?? null, maxPages: 8 }
    )

    return NextResponse.json({ success: true, data: result })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/campingplaetze/research-preview')
  }
}
