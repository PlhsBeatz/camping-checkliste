import { NextResponse } from 'next/server'
import { getCampingplatzById, reorderCampingplatzFotos } from '@/lib/db/campingplaetze'
import { legacyNull, withAuth, zIdList } from '@/lib/api-handler'
import { z } from 'zod'

const reorderSchema = z.object({ orderedIds: zIdList(500).nullish().transform(legacyNull) })

export const POST = withAuth<{ id: string }, typeof reorderSchema>(
  async ({ db, body, params, tenant }) => {
    const { id: campingplatzId } = params
    if (!campingplatzId) {
      return NextResponse.json({ success: false, error: 'Fehlende ID' }, { status: 400 })
    }

    const orderedIds = body.orderedIds
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return NextResponse.json({ success: false, error: 'orderedIds erforderlich' }, { status: 400 })
    }

    const cp = await getCampingplatzById(db, tenant.id, campingplatzId)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const ok = await reorderCampingplatzFotos(db, tenant.id, campingplatzId, orderedIds)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Sortierung fehlgeschlagen' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/campingplaetze/[id]/fotos/reorder', role: 'admin', schema: reorderSchema }
)
