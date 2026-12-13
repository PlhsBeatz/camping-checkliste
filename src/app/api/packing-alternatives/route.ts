import { NextResponse } from 'next/server'
import { getPackingItems, getPacklisteId } from '@/lib/db/packing'
import {
  conflictIfAdding,
  conflictsForPackingList,
  createAlternativeGroup,
  deleteAlternativeGroup,
  listAlternativeGroups,
  pruneXorIgnoresForPackliste,
  replacementAfterRemoving,
} from '@/lib/packing-alternatives'
import { legacyNull, withAuth, zIdList, zOptId, zText } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const createSchema = z.object({
  gegenstandIds: zIdList(200).nullish().transform(legacyNull),
  options: z.array(zIdList(200)).max(50).nullish().transform(legacyNull),
  titel: zText(200).nullish().transform(legacyNull),
})

const deleteSchema = z.object({ id: zOptId.nullish().transform(legacyNull) })

const getQuery = z.object({
  vacationId: zOptId.optional(),
  addingId: zOptId.optional(),
  removedId: zOptId.optional(),
  removedWas: z.string().max(500).optional(),
})

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const { vacationId, addingId, removedId } = query
    const removedWas = query.removedWas ?? ''

    const groups = await listAlternativeGroups(db, tenant.id)
    if (!vacationId) {
      return NextResponse.json({
        success: true,
        data: { groups, conflicts: [], addConflict: null, replacement: null, ignoredGroupIds: [] },
      })
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const items = await getPackingItems(db, tenant.id, vacationId)
    const packedIds = items.map((i) => i.gegenstand_id).filter((id): id is string => !!id)
    const packlisteId = await getPacklisteId(db, tenant.id, vacationId)
    const ignoredGroupIds = packlisteId
      ? await pruneXorIgnoresForPackliste(db, tenant.id, packlisteId, groups, packedIds)
      : []
    const ignored = new Set(ignoredGroupIds)
    const conflicts = conflictsForPackingList(groups, packedIds).filter(
      (c) => !ignored.has(c.group_id)
    )
    const addConflict = addingId ? conflictIfAdding(groups, packedIds, addingId) : null
    const replacement =
      removedId ? replacementAfterRemoving(groups, packedIds, removedId, removedWas) : null
    return NextResponse.json({
      success: true,
      data: { groups, conflicts, addConflict, replacement, ignoredGroupIds },
    })
  },
  { route: 'GET /api/packing-alternatives', query: getQuery }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const input = body.options && body.options.length >= 2 ? body.options : (body.gegenstandIds ?? [])
    const group = await createAlternativeGroup(db, tenant.id, input, body.titel ?? null)
    if (!group) {
      return NextResponse.json(
        { success: false, error: 'Mindestens zwei Gegenstände auf zwei Seiten' },
        { status: 400 }
      )
    }
    return NextResponse.json({ success: true, data: group })
  },
  { route: 'POST /api/packing-alternatives', schema: createSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, body, tenant }) => {
    if (!body.id) {
      return NextResponse.json({ success: false, error: 'id erforderlich' }, { status: 400 })
    }
    const ok = await deleteAlternativeGroup(db, tenant.id, body.id)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Gruppe nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/packing-alternatives', schema: deleteSchema, role: 'admin' }
)
