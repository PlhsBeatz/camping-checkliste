import { NextResponse } from 'next/server'
import { suggestCategoryForName } from '@/lib/packing-category-suggest'
import { legacyNull, modulWirksam, withAuth, zText } from '@/lib/api-handler'
import { z } from 'zod'

const categorySchema = z.object({
  name: zText(300).nullish().transform(legacyNull),
  /** Auch „Gepackt für“ vorschlagen (#473) */
  gepackt_fuer: z.boolean().optional(),
})

export const POST = withAuth(
  async ({ db, env, body, tenant, userContext }) => {
    const name = body.name?.trim() ?? ''
    if (name.length < 2) {
      return NextResponse.json({ success: true, data: null })
    }
    const match = await suggestCategoryForName(db, tenant.id, name, {
      apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
      // KI nur mit eingeschaltetem Modul KI-Recherche (#255); Regeln aus eigenen Daten gibt es immer
      allowAi: modulWirksam(tenant, 'ki_recherche'),
      locale: userContext.sprache,
      gepacktFuer: body.gepackt_fuer === true,
    })
    return NextResponse.json({ success: true, data: match })
  },
  { route: 'POST /api/suggestions/category', schema: categorySchema }
)
