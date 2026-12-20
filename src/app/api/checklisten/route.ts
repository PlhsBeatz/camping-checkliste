import { NextResponse } from 'next/server'
import { getChecklistenFullTree, createCheckliste, reorderChecklisten } from '@/lib/db/checklisten'
import { normalizeHubAnlass } from '@/lib/checkliste-hub-anlass'
import { withAuth, zIdList, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({
  titel: zText(300).nullish(),
  /** Unbekannte Werte → 'keine' (normalizeHubAnlass) */
  hub_anlass: z.unknown().optional(),
})

const reorderSchema = z.object({ orderedIds: zIdList(1000).nullish() })

export const GET = withAuth(
  async ({ db, tenant }) => {
    const data = await getChecklistenFullTree(db, tenant.id)
    return NextResponse.json({ success: true, data })
  },
  { modul: 'checklisten', route: 'GET /api/checklisten' }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const titel = body.titel ?? ''
    if (!titel) {
      return apiErrorResponse(400, 'validation', 'titel ist erforderlich')
    }
    const id = await createCheckliste(db, tenant.id, titel, normalizeHubAnlass(body.hub_anlass))
    if (!id) {
      return apiErrorResponse(500, 'internal', 'Checkliste konnte nicht angelegt werden')
    }
    return NextResponse.json({ success: true, id }, { status: 201 })
  },
  { modul: 'checklisten', route: 'POST /api/checklisten', schema: createSchema, role: 'admin' }
)

/** Reihenfolge der Checklisten (Übersicht) */
export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const orderedIds = body.orderedIds
    if (!orderedIds || orderedIds.length === 0) {
      return apiErrorResponse(400, 'validation', 'orderedIds (string[]) erforderlich')
    }
    await reorderChecklisten(db, tenant.id, orderedIds)
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'PUT /api/checklisten', schema: reorderSchema, role: 'admin' }
)
