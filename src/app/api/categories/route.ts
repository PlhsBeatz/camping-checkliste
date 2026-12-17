import { NextResponse } from 'next/server'
import { z } from 'zod'
import {
  getCategoriesWithMainCategories,
  createCategory,
  updateCategory,
  deleteCategory,
} from '@/lib/db/categories'
import { ApiError, withAuth, zId, zPauschalFields, zReihenfolge, zRequiredText } from '@/lib/api-handler'

/** Hauptkategorie-ID kommt teils als Zahl aus Alt-Clients */
const zHauptkategorieId = z.union([zId, z.number()]).transform(String)

const createSchema = z.object({
  titel: zRequiredText(100),
  hauptkategorieId: zHauptkategorieId,
  reihenfolge: zReihenfolge,
  ...zPauschalFields,
})

const updateSchema = z.object({
  id: zId,
  titel: zRequiredText(100),
  hauptkategorieId: zHauptkategorieId.optional(),
  reihenfolge: zReihenfolge,
  ...zPauschalFields,
})

const deleteQuery = z.object({ id: zId })

export const GET = withAuth(
  async ({ db, tenant }) => {
    const categories = await getCategoriesWithMainCategories(db, tenant.id)
    return NextResponse.json({ success: true, data: categories })
  },
  { route: 'GET /api/categories', gast: true }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const { titel, hauptkategorieId, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id } = body
    const id = await createCategory(
      db,
      tenant.id,
      titel,
      hauptkategorieId,
      reihenfolge,
      pauschalgewicht,
      pauschal_pro_person,
      pauschal_transport_id
    )
    if (!id) throw new ApiError(400, 'validation', 'Kategorie konnte nicht angelegt werden')
    return NextResponse.json({ success: true, id }, { status: 201 })
  },
  { route: 'POST /api/categories', schema: createSchema, role: 'admin' }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const { id, titel, hauptkategorieId, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id } =
      body
    const success = await updateCategory(
      db,
      tenant.id,
      id,
      titel,
      hauptkategorieId,
      reihenfolge,
      pauschalgewicht,
      pauschal_pro_person,
      pauschal_transport_id
    )
    if (!success) throw new ApiError(400, 'validation', 'Kategorie konnte nicht aktualisiert werden')
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/categories', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const success = await deleteCategory(db, tenant.id, query.id)
    if (!success) throw new ApiError(400, 'validation', 'Kategorie konnte nicht gelöscht werden')
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/categories', query: deleteQuery, role: 'admin' }
)
