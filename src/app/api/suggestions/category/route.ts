import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { requireAuth } from '@/lib/api-auth'
import { suggestCategoryForName } from '@/lib/packing-category-suggest'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'

const categorySchema = z.object({ name: zText(300).nullish().transform(legacyNull) })


export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, categorySchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const name = body.name?.trim() ?? ''
    if (name.length < 2) {
      return NextResponse.json({ success: true, data: null })
    }
    const match = await suggestCategoryForName(db, name, {
      apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
      allowAi: true,
    })
    return NextResponse.json({ success: true, data: match })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/suggestions/category')
  }
}
