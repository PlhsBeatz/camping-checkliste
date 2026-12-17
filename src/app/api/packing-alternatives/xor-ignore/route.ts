import { NextResponse } from 'next/server'
import type { D1Database } from '@cloudflare/workers-types'
import { getPackingItems, getPacklisteId } from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import {
  clearXorIgnoreForPackliste,
  ignoreXorGroupForPackliste,
  listAlternativeGroups,
  pruneXorIgnoresForPackliste,
} from '@/lib/packing-alternatives'
import { legacyNull, withAuth, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const getQuery = z.object({ vacationId: zOptId.optional() })

const ignoreSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  gruppeId: zOptId.nullish().transform(legacyNull),
})

async function ignoredIdsForVacation(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<string[]> {
  const packlisteId = await getPacklisteId(db, mandantId, vacationId)
  if (!packlisteId) return []

  const [groups, items] = await Promise.all([
    listAlternativeGroups(db, mandantId),
    getPackingItems(db, mandantId, vacationId),
  ])
  const packedIds = items.map((i) => i.gegenstand_id).filter((id): id is string => !!id)
  return pruneXorIgnoresForPackliste(db, mandantId, packlisteId, groups, packedIds)
}

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const vacationId = query.vacationId
    if (!vacationId) {
      return NextResponse.json({ error: 'vacationId ist erforderlich' }, { status: 400 })
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const ignoredGroupIds = await ignoredIdsForVacation(db, tenant.id, vacationId)
    return NextResponse.json({ success: true, data: { ignoredGroupIds } })
  },
  { route: 'GET /api/packing-alternatives/xor-ignore', query: getQuery, gast: true }
)

export const POST = withAuth(
  async ({ db, env, body, userContext, tenant }) => {
    const { vacationId, gruppeId } = body
    if (!vacationId || !gruppeId) {
      return NextResponse.json(
        { error: 'vacationId und gruppeId sind erforderlich' },
        { status: 400 }
      )
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const packlisteId = await getPacklisteId(db, tenant.id, vacationId)
    if (!packlisteId) {
      return NextResponse.json({ error: 'Keine Packliste für diesen Urlaub' }, { status: 404 })
    }

    const ok = await ignoreXorGroupForPackliste(db, tenant.id, packlisteId, gruppeId)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Ignorieren fehlgeschlagen' }, { status: 500 })
    }

    await notifyPackingSyncChange(env, vacationId)
    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/packing-alternatives/xor-ignore', schema: ignoreSchema, gast: true }
)

export const DELETE = withAuth(
  async ({ db, env, body, userContext, tenant }) => {
    const { vacationId, gruppeId } = body
    if (!vacationId || !gruppeId) {
      return NextResponse.json(
        { error: 'vacationId und gruppeId sind erforderlich' },
        { status: 400 }
      )
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const packlisteId = await getPacklisteId(db, tenant.id, vacationId)
    if (!packlisteId) {
      return NextResponse.json({ error: 'Keine Packliste für diesen Urlaub' }, { status: 404 })
    }

    const ok = await clearXorIgnoreForPackliste(db, tenant.id, packlisteId, gruppeId)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Löschen fehlgeschlagen' }, { status: 500 })
    }

    await notifyPackingSyncChange(env, vacationId)
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/packing-alternatives/xor-ignore', schema: ignoreSchema, gast: true }
)
