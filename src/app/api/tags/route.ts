import { NextResponse } from 'next/server'
import { getTags, createTag, updateTag, deleteTag } from '@/lib/db/tags'
import { legacyNull, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({
  titel: zText(100).nullish().transform(legacyNull),
  tag_kategorie_id: zOptId.nullish().transform(legacyNull),
  reihenfolge: z.number().int().nullish().transform(legacyNull),
  farbe: zText(50).nullish(),
  icon: zText(100).nullish(),
  beschreibung: zText(2000).nullish(),
})

const updateSchema = z.object({
  id: zOptId.nullish().transform(legacyNull),
  titel: zText(100).nullish().transform(legacyNull),
  tag_kategorie_id: zOptId.nullish().transform(legacyNull),
  reihenfolge: z.number().int().nullish().transform(legacyNull),
  farbe: zText(50).nullish(),
  icon: zText(100).nullish(),
  beschreibung: zText(2000).nullish(),
})

const idQuery = z.object({ id: zOptId.optional() })

export const GET = withAuth(
  async ({ db, tenant }) => {
    const tags = await getTags(db, tenant.id)

    return NextResponse.json({ success: true, data: tags })
  },
  { route: 'GET /api/tags' }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const { titel, tag_kategorie_id: tagKategorieId, reihenfolge, farbe, icon, beschreibung } = body

    if (!titel || !tagKategorieId) {
      return apiErrorResponse(400, 'validation', 'titel und tag_kategorie_id sind erforderlich')
    }

    const r = reihenfolge ?? 0
    const id = await createTag(db, tenant.id, titel, tagKategorieId, r, farbe, icon, beschreibung)

    if (!id) {
      return apiErrorResponse(400, 'validation', 'Failed to create tag')
    }

    return NextResponse.json({ success: true, id }, { status: 201 })
  },
  { route: 'POST /api/tags', schema: createSchema, role: 'admin' }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const { id, titel, tag_kategorie_id: tagKategorieId, reihenfolge, farbe, icon, beschreibung } = body

    if (!id || !titel || !tagKategorieId || reihenfolge === undefined) {
      return apiErrorResponse(400, 'validation', 'id, titel, tag_kategorie_id und reihenfolge sind erforderlich')
    }

    const success = await updateTag(db, tenant.id, id, titel, tagKategorieId, reihenfolge, farbe, icon, beschreibung)

    if (!success) {
      return apiErrorResponse(400, 'validation', 'Failed to update tag')
    }

    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/tags', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const id = query.id

    if (!id) {
      return apiErrorResponse(400, 'validation', 'id is required')
    }

    const success = await deleteTag(db, tenant.id, id)

    if (!success) {
      return apiErrorResponse(400, 'validation', 'Failed to delete tag')
    }

    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/tags', query: idQuery, role: 'admin' }
)
