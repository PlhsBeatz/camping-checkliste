import { NextResponse } from 'next/server'
import { z } from 'zod'
import {
  getMainCategories,
  createMainCategory,
  updateMainCategory,
  deleteMainCategory,
} from '@/lib/db/categories'
import { ApiError, withAuth, zId, zPauschalFields, zReihenfolge, zRequiredText } from '@/lib/api-handler'

const createSchema = z.object({
  titel: zRequiredText(100),
  reihenfolge: zReihenfolge,
  ...zPauschalFields,
})

const updateSchema = createSchema.extend({ id: zId })

const deleteQuery = z.object({ id: zId })

export const GET = withAuth(
  async ({ db, tenant }) => {
    const mainCategories = await getMainCategories(db, tenant.id)
    return NextResponse.json({ success: true, data: mainCategories })
  },
  { route: 'GET /api/main-categories', gast: true }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const { titel, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id } = body
    const id = await createMainCategory(
      db,
      tenant.id,
      titel,
      reihenfolge,
      pauschalgewicht,
      pauschal_pro_person,
      pauschal_transport_id
    )
    if (!id) throw new ApiError(400, 'validation', 'Hauptkategorie konnte nicht angelegt werden')
    return NextResponse.json({ success: true, id }, { status: 201 })
  },
  { route: 'POST /api/main-categories', schema: createSchema, role: 'admin' }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const { id, titel, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id } = body
    const success = await updateMainCategory(
      db,
      tenant.id,
      id,
      titel,
      reihenfolge,
      pauschalgewicht,
      pauschal_pro_person,
      pauschal_transport_id
    )
    if (!success) throw new ApiError(400, 'validation', 'Hauptkategorie konnte nicht aktualisiert werden')
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/main-categories', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const success = await deleteMainCategory(db, tenant.id, query.id)
    if (!success) {
      throw new ApiError(400, 'validation', 'Hauptkategorie konnte nicht gelöscht werden – enthält sie noch Kategorien?')
    }
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/main-categories', query: deleteQuery, role: 'admin' }
)
