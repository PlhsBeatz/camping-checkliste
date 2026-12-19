import { NextResponse } from 'next/server'
import { getFaelligkeitVorlagen, createFaelligkeitVorlage } from '@/lib/db/wartung'
import { requireReadWartung } from '@/lib/api-auth'
import { normalizeFaelligkeitTyp } from '@/lib/faelligkeit-status'
import { legacyNull, withAuth, zText } from '@/lib/api-handler'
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

export const GET = withAuth(
  async ({ db, tenant }) => {
    const data = await getFaelligkeitVorlagen(db, tenant.id)
    return NextResponse.json({ success: true, data })
  },
  { modul: 'wartung', route: 'GET /api/faelligkeit-vorlagen', permission: requireReadWartung }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    if (!body.name?.trim()) {
      return NextResponse.json({ error: 'name ist erforderlich' }, { status: 400 })
    }
    if (!body.typ) {
      return NextResponse.json({ error: 'typ ist erforderlich' }, { status: 400 })
    }

    const created = await createFaelligkeitVorlage(db, tenant.id, {
      name: body.name.trim(),
      kategorie: body.kategorie,
      typ: normalizeFaelligkeitTyp(body.typ),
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
    if (!created) {
      return NextResponse.json({ error: 'Erstellen fehlgeschlagen' }, { status: 400 })
    }
    return NextResponse.json({ success: true, data: created }, { status: 201 })
  },
  { modul: 'wartung', route: 'POST /api/faelligkeit-vorlagen', schema: vorlageSchema, role: 'admin' }
)
