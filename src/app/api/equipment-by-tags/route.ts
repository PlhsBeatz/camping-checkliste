import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import {
  getEquipmentByTags,
  getTagsForEquipmentBatch,
  getStandardMitreisendeForEquipmentBatch,
} from '@/lib/db/tags'
import { requireAuth } from '@/lib/api-auth'
import { serverError } from '@/lib/api-handler'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const { searchParams } = new URL(request.url)
    
    const tagIds = searchParams.getAll('tagIds')
    const includeStandard = searchParams.get('includeStandard') === 'true'

    const items = await getEquipmentByTags(db, tagIds, includeStandard)
    const gegenstandIds = items.map((item) => String(item.id))

    // Batch: Tags und Standard-Mitreisende laden (für Generator: ausgewaehlte-Zuordnung)
    const [tagsMap, smMap] = await Promise.all([
      getTagsForEquipmentBatch(db, gegenstandIds),
      getStandardMitreisendeForEquipmentBatch(db, gegenstandIds),
    ])
    for (const item of items) {
      const id = String(item.id)
      item.tags = tagsMap.get(id) || []
      item.standard_mitreisende = smMap.get(id) || []
    }

    const res = NextResponse.json({ success: true, data: items })
    res.headers.set(
      'Cache-Control',
      'public, max-age=300, s-maxage=300, stale-while-revalidate=600'
    )
    return res
  } catch (error: unknown) {
    return serverError(error, 'GET /api/equipment-by-tags')
  }
}
