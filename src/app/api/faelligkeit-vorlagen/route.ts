import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getFaelligkeitVorlagen, createFaelligkeitVorlage } from '@/lib/db/wartung'
import { requireAuth, requireAdmin, requireReadWartung } from '@/lib/api-auth'
import { normalizeFaelligkeitTyp } from '@/lib/faelligkeit-status'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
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


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadWartung(auth.userContext)
    if (readErr) return readErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const data = await getFaelligkeitVorlagen(db)
    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/faelligkeit-vorlagen')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const parsedBody = await parseJsonBody(request, vorlageSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (!body.name?.trim()) {
      return NextResponse.json({ error: 'name ist erforderlich' }, { status: 400 })
    }
    if (!body.typ) {
      return NextResponse.json({ error: 'typ ist erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const created = await createFaelligkeitVorlage(db, {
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
  } catch (error: unknown) {
    return serverError(error, 'POST /api/faelligkeit-vorlagen')
  }
}
