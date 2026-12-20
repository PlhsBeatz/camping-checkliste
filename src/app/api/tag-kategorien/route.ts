import { NextResponse } from 'next/server'
import {
  getTagKategorien,
  updateTagKategorie,
  createTagKategorie,
  deleteTagKategorie,
} from '@/lib/db/tags'
import { legacyNull, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({ titel: zText(100).nullish().transform(legacyNull), reihenfolge: z.number().int().nullish().transform(legacyNull) })

const updateSchema = z.object({ id: zOptId.nullish().transform(legacyNull), titel: zText(100).nullish().transform(legacyNull), reihenfolge: z.number().int().nullish().transform(legacyNull) })

const idQuery = z.object({ id: zOptId.optional() })

export const GET = withAuth(
  async ({ db, tenant }) => {
    const data = await getTagKategorien(db, tenant.id)
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/tag-kategorien' }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const { titel, reihenfolge } = body

    if (!titel?.trim()) {
      return apiErrorResponse(400, 'validation', 'titel ist erforderlich')
    }

    const r = reihenfolge ?? 0
    const id = await createTagKategorie(db, tenant.id, titel.trim(), r)
    if (!id) {
      return apiErrorResponse(400, 'validation', 'Erstellen fehlgeschlagen')
    }
    return NextResponse.json({ success: true, id }, { status: 201 })
  },
  { route: 'POST /api/tag-kategorien', schema: createSchema, role: 'admin' }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const { id, titel, reihenfolge } = body

    if (!id || titel === undefined || titel === '' || reihenfolge === undefined) {
      return apiErrorResponse(400, 'validation', 'id, titel und reihenfolge sind erforderlich')
    }

    const success = await updateTagKategorie(db, tenant.id, id, titel, reihenfolge)
    if (!success) {
      return apiErrorResponse(400, 'validation', 'Aktualisierung fehlgeschlagen')
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/tag-kategorien', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const id = query.id
    if (!id) {
      return apiErrorResponse(400, 'validation', 'id ist erforderlich')
    }
    const success = await deleteTagKategorie(db, tenant.id, id)
    if (!success) {
      return apiErrorResponse(400, 'validation', 'Löschen fehlgeschlagen')
    }
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/tag-kategorien', query: idQuery, role: 'admin' }
)
