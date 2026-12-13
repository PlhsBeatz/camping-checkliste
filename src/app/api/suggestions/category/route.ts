import { NextResponse } from 'next/server'
import { suggestCategoryForName } from '@/lib/packing-category-suggest'
import { legacyNull, withAuth, zText } from '@/lib/api-handler'
import { z } from 'zod'

const categorySchema = z.object({ name: zText(300).nullish().transform(legacyNull) })

export const POST = withAuth(
  async ({ db, env, body, tenant }) => {
    const name = body.name?.trim() ?? ''
    if (name.length < 2) {
      return NextResponse.json({ success: true, data: null })
    }
    const match = await suggestCategoryForName(db, tenant.id, name, {
      apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
      allowAi: true,
    })
    return NextResponse.json({ success: true, data: match })
  },
  { route: 'POST /api/suggestions/category', schema: categorySchema }
)
