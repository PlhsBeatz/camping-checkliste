import { NextResponse } from 'next/server'
import { updateFaelligkeitVorlage, deleteFaelligkeitVorlage } from '@/lib/db/wartung'
import { normalizeFaelligkeitTyp } from '@/lib/faelligkeit-status'
import { ApiError, legacyNull, withAuth, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'
import { zFaelligkeitKategorie, zFaelligkeitTyp, zIntervallEinheit, zIntervallRhythmus, zIntervallWert, zWarnungTage } from '@/lib/api-schemas'

const vorlageSchema = z.object({
  name: zText(200).nullish().transform(legacyNull),
  kategorie: zFaelligkeitKategorie.nullish().transform(legacyNull),
  typ: zFaelligkeitTyp.nullish().transform(legacyNull),
  intervall_einheit: zIntervallEinheit.nullish(),
  intervall_wert: zIntervallWert.nullish(),
  intervall_rhythmus: zIntervallRhythmus.nullish(),
  warnung_tage_vorher: zWarnungTage.nullish().transform(legacyNull),
  sicherheitsrelevant: z.boolean().nullish().transform(legacyNull),
  quittierung_erforderlich: z.boolean().nullish().transform(legacyNull),
  notizen: zText(5000).nullish(),
  hinweis: zText(2000).nullish(),
  sort_order: z.number().int().nullish().transform(legacyNull),
})

export const PUT = withAuth<{ id: string }, typeof vorlageSchema>(
  async ({ db, body, params, tenant }) => {
    if (body.name !== undefined && !body.name.trim()) {
      return apiErrorResponse(400, 'validation', 'name darf nicht leer sein')
    }

    const updated = await updateFaelligkeitVorlage(db, tenant.id, params.id, {
      name: body.name?.trim(),
      kategorie: body.kategorie,
      typ: body.typ ? normalizeFaelligkeitTyp(body.typ) : undefined,
      intervall_einheit: body.intervall_einheit,
      intervall_wert: body.intervall_wert,
      intervall_rhythmus: body.intervall_rhythmus,
      warnung_tage_vorher: body.warnung_tage_vorher,
      sicherheitsrelevant: body.sicherheitsrelevant,
      quittierung_erforderlich: body.quittierung_erforderlich,
      notizen: body.notizen,
      hinweis: body.hinweis,
      sort_order: body.sort_order,
    })
    // Unbekannt oder aus einem anderen Team (#416)
    if (!updated) throw new ApiError(404, 'not_found', 'Vorlage nicht gefunden')
    return NextResponse.json({ success: true, data: updated })
  },
  { modul: 'wartung', route: 'PUT /api/faelligkeit-vorlagen/[id]', schema: vorlageSchema, role: 'admin' }
)

export const DELETE = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const ok = await deleteFaelligkeitVorlage(db, tenant.id, params.id)
    if (!ok) throw new ApiError(404, 'not_found', 'Vorlage nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'wartung', route: 'DELETE /api/faelligkeit-vorlagen/[id]', role: 'admin' }
)
