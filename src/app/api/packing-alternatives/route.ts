import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getPackingItems, getPacklisteId } from '@/lib/db/packing'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import {
  conflictIfAdding,
  conflictsForPackingList,
  createAlternativeGroup,
  deleteAlternativeGroup,
  listAlternativeGroups,
  pruneXorIgnoresForPackliste,
  replacementAfterRemoving,
} from '@/lib/packing-alternatives'
import { legacyNull, parseJsonBody, serverError, zIdList, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({
  gegenstandIds: zIdList(200).nullish().transform(legacyNull),
  options: z.array(zIdList(200)).max(50).nullish().transform(legacyNull),
  titel: zText(200).nullish().transform(legacyNull),
})

const deleteSchema = z.object({ id: zOptId.nullish().transform(legacyNull) })


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const params = new URL(request.url).searchParams
    const vacationId = params.get('vacationId')
    const addingId = params.get('addingId')
    const removedId = params.get('removedId')
    const removedWas = params.get('removedWas') ?? ''

    const groups = await listAlternativeGroups(db)
    if (!vacationId) {
      return NextResponse.json({
        success: true,
        data: { groups, conflicts: [], addConflict: null, replacement: null, ignoredGroupIds: [] },
      })
    }

    const mitreisende = await getMitreisendeForVacation(db, vacationId)
    if (!canAccessVacation(auth.userContext, mitreisende.map((m) => m.id))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const items = await getPackingItems(db, vacationId)
    const packedIds = items.map((i) => i.gegenstand_id).filter((id): id is string => !!id)
    const packlisteId = await getPacklisteId(db, vacationId)
    const ignoredGroupIds = packlisteId
      ? await pruneXorIgnoresForPackliste(db, packlisteId, groups, packedIds)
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
  } catch (error: unknown) {
    return serverError(error, 'GET /api/packing-alternatives')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, createSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const input = body.options && body.options.length >= 2 ? body.options : (body.gegenstandIds ?? [])
    const group = await createAlternativeGroup(db, input, body.titel ?? null)
    if (!group) {
      return NextResponse.json(
        { success: false, error: 'Mindestens zwei Gegenstände auf zwei Seiten' },
        { status: 400 }
      )
    }
    return NextResponse.json({ success: true, data: group })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/packing-alternatives')
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, deleteSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (!body.id) {
      return NextResponse.json({ success: false, error: 'id erforderlich' }, { status: 400 })
    }
    const ok = await deleteAlternativeGroup(db, body.id)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Gruppe nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/packing-alternatives')
  }
}
