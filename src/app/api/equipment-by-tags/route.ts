import { NextResponse } from 'next/server'
import {
  getEquipmentByTags,
  getTagsForEquipmentBatch,
  getStandardMitreisendeForEquipmentBatch,
} from '@/lib/db/tags'
import { ApiError, formatZodError, withAuth, zId, zodFieldErrors } from '@/lib/api-handler'
import { z } from 'zod'

// `tagIds` kommt mehrfach (?tagIds=a&tagIds=b) – deshalb per getAll statt `query`-Schema
const zTagIds = z.array(zId).max(500)

export const GET = withAuth(
  async ({ db, request, tenant }) => {
    const { searchParams } = request.nextUrl
    const parsedTagIds = zTagIds.safeParse(searchParams.getAll('tagIds'))
    if (!parsedTagIds.success) throw new ApiError(400, 'validation', formatZodError(parsedTagIds.error), zodFieldErrors(parsedTagIds.error))
    const tagIds = parsedTagIds.data
    const includeStandard = searchParams.get('includeStandard') === 'true'

    const items = await getEquipmentByTags(db, tenant.id, tagIds, includeStandard)
    const gegenstandIds = items.map((item) => String(item.id))

    // Batch: Tags und Standard-Mitreisende laden (für Generator: ausgewaehlte-Zuordnung)
    const [tagsMap, smMap] = await Promise.all([
      getTagsForEquipmentBatch(db, tenant.id, gegenstandIds),
      getStandardMitreisendeForEquipmentBatch(db, tenant.id, gegenstandIds),
    ])
    for (const item of items) {
      const id = String(item.id)
      item.tags = tagsMap.get(id) || []
      item.standard_mitreisende = smMap.get(id) || []
    }

    return NextResponse.json({ success: true, data: items })
  },
  { route: 'GET /api/equipment-by-tags' }
)
