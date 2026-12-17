import { NextResponse } from 'next/server'
import {
  getTagKategorien,
  updateTagKategorie,
  createTagKategorie,
  deleteTagKategorie,
} from '@/lib/db/tags'
import { legacyNull, withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({ titel: zText(100).nullish().transform(legacyNull), reihenfolge: z.number().int().nullish().transform(legacyNull) })

const updateSchema = z.object({ id: zOptId.nullish().transform(legacyNull), titel: zText(100).nullish().transform(legacyNull), reihenfolge: z.number().int().nullish().transform(legacyNull) })

const idQuery = z.object({ id: zOptId.optional() })

export const GET = withAuth(
  async ({ db, tenant }) => {
    const data = await getTagKategorien(db, tenant.id)
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/tag-kategorien', gast: true }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const { titel, reihenfolge } = body

    if (!titel?.trim()) {
      return NextResponse.json({ error: 'titel ist erforderlich' }, { status: 400 })
    }

    const r = reihenfolge ?? 0
    const id = await createTagKategorie(db, tenant.id, titel.trim(), r)
    if (!id) {
      return NextResponse.json({ error: 'Erstellen fehlgeschlagen' }, { status: 400 })
    }
    return NextResponse.json({ success: true, id }, { status: 201 })
  },
  { route: 'POST /api/tag-kategorien', schema: createSchema, role: 'admin' }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const { id, titel, reihenfolge } = body

    if (!id || titel === undefined || titel === '' || reihenfolge === undefined) {
      return NextResponse.json({ error: 'id, titel und reihenfolge sind erforderlich' }, { status: 400 })
    }

    const success = await updateTagKategorie(db, tenant.id, id, titel, reihenfolge)
    if (!success) {
      return NextResponse.json({ error: 'Aktualisierung fehlgeschlagen' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/tag-kategorien', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const id = query.id
    if (!id) {
      return NextResponse.json({ error: 'id ist erforderlich' }, { status: 400 })
    }
    const success = await deleteTagKategorie(db, tenant.id, id)
    if (!success) {
      return NextResponse.json({ error: 'Löschen fehlgeschlagen' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/tag-kategorien', query: idQuery, role: 'admin' }
)
