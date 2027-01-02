import { NextResponse } from 'next/server'
import {
  getFaelligkeit,
  getFaelligkeitHistorieEntry,
  updateFaelligkeitHistorie,
  deleteFaelligkeitHistorie,
} from '@/lib/db/wartung'
import { requireWriteWartung } from '@/lib/api-auth'
import { legacyNull, withAuth, zDate, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'
import { zFaelligkeitEreignisTyp } from '@/lib/api-schemas'

const historieUpdateSchema = z.object({
  ereignis_typ: zFaelligkeitEreignisTyp.nullish().transform(legacyNull),
  datum: zDate.nullish().transform(legacyNull),
  notiz: zText(5000).nullish(),
})

type Params = { id: string; historieId: string }

export const PUT = withAuth<Params, typeof historieUpdateSchema>(
  async ({ db, body, params, tenant }) => {
    const { id, historieId } = params
    const exists = await getFaelligkeit(db, tenant.id, id)
    if (!exists) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const existing = await getFaelligkeitHistorieEntry(db, tenant.id, historieId)
    if (!existing || existing.faelligkeit_id !== id) {
      return apiErrorResponse(404, 'not_found', 'Eintrag im Verlauf nicht gefunden')
    }

    const entry = await updateFaelligkeitHistorie(db, tenant.id, historieId, body)
    if (!entry) {
      return apiErrorResponse(500, 'internal', 'Der Verlauf konnte nicht aktualisiert werden')
    }
    return NextResponse.json({ success: true, data: entry })
  },
  {
    modul: 'wartung',
    route: 'PUT /api/faelligkeiten/[id]/historie/[historieId]',
    schema: historieUpdateSchema,
    permission: requireWriteWartung,
  }
)

export const DELETE = withAuth<Params>(
  async ({ db, params, tenant }) => {
    const { id, historieId } = params
    const exists = await getFaelligkeit(db, tenant.id, id)
    if (!exists) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const existing = await getFaelligkeitHistorieEntry(db, tenant.id, historieId)
    if (!existing || existing.faelligkeit_id !== id) {
      return apiErrorResponse(404, 'not_found', 'Eintrag im Verlauf nicht gefunden')
    }

    const ok = await deleteFaelligkeitHistorie(db, tenant.id, historieId)
    if (!ok) {
      return apiErrorResponse(500, 'internal', 'Der Verlauf konnte nicht gelöscht werden')
    }
    return NextResponse.json({ success: true })
  },
  { modul: 'wartung', route: 'DELETE /api/faelligkeiten/[id]/historie/[historieId]', permission: requireWriteWartung }
)
