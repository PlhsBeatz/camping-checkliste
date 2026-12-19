import { NextResponse } from 'next/server'
import {
  getVerbrauchMedium,
  getVerbrauchMedienAusruestungLinks,
  setVerbrauchMediumAusruestung,
} from '@/lib/db/verbrauch'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, withAuth } from '@/lib/api-handler'
import { z } from 'zod'

const ausruestungSchema = z.object({ equipment_ids: z.unknown().nullish().transform(legacyNull) })

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const medium = await getVerbrauchMedium(db, tenant.id, params.id)
    if (!medium) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    const links = await getVerbrauchMedienAusruestungLinks(db, tenant.id, params.id)
    return NextResponse.json({ success: true, data: links })
  },
  { modul: 'verbrauch', route: 'GET /api/verbrauch-medien/[id]/ausruestung', permission: requireReadWartung }
)

export const PUT = withAuth<{ id: string }, typeof ausruestungSchema>(
  async ({ db, body, params, tenant }) => {
    const equipmentIds = Array.isArray(body.equipment_ids)
      ? body.equipment_ids.filter((x): x is string => typeof x === 'string')
      : []

    const medium = await getVerbrauchMedium(db, tenant.id, params.id)
    if (!medium) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }

    const links = await setVerbrauchMediumAusruestung(db, tenant.id, params.id, equipmentIds)
    return NextResponse.json({ success: true, data: links })
  },
  {
    modul: 'verbrauch',
    route: 'PUT /api/verbrauch-medien/[id]/ausruestung',
    schema: ausruestungSchema,
    permission: requireWriteWartung,
  }
)
