import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getTranslations } from 'next-intl/server'
import { withAuth, zRequiredText } from '@/lib/api-handler'
import { legeMandantAn, ladeMandant, listeMandanten } from '@/lib/betrieb/mandanten'
import { gueltigeZeitzone } from '@/lib/tageslauf'

/** Betriebsbereich (#410): Teams auflisten und anlegen – nur Stammdaten, keine Inhalte */
export const GET = withAuth(
  async ({ db }) => NextResponse.json({ success: true, data: await listeMandanten(db) }),
  { route: 'GET /api/betrieb/mandanten', operator: true }
)

const anlegenSchema = z.object({
  name: zRequiredText(100),
  zeitzone: z.string().trim().max(64).optional(),
})

export const POST = withAuth(
  async ({ db, body, betreiber }) => {
    const t = await getTranslations('betrieb')
    const id = await legeMandantAn(db, betreiber, {
      name: body.name,
      zeitzone: gueltigeZeitzone(body.zeitzone),
      standardHaushaltName: t('standardHaushalt'),
    })
    return NextResponse.json({ success: true, data: await ladeMandant(db, id) }, { status: 201 })
  },
  { route: 'POST /api/betrieb/mandanten', operator: true, schema: anlegenSchema }
)
