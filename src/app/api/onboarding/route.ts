import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth } from '@/lib/api-handler'
import { DETAILGRADE, REISEARTEN, waehleStarterAusruestung } from '@/lib/katalog/starter-katalog'
import { importiereStarterAusruestung, onboardingUeberspringen } from '@/lib/db/starter-ausruestung'

const schema = z.discriminatedUnion('aktion', [
  z.object({ aktion: z.literal('importieren'), reiseart: z.enum(REISEARTEN), detailgrad: z.enum(DETAILGRADE) }),
  z.object({ aktion: z.literal('ueberspringen') }),
])

/** Onboarding (#256): Starter-Ausrüstung als Kopie übernehmen oder das Angebot überspringen */
export const POST = withAuth(
  async ({ db, body, tenant }) => {
    if (body.aktion === 'ueberspringen') {
      await onboardingUeberspringen(db, tenant.id)
      return NextResponse.json({ success: true, data: { angelegt: 0 } })
    }
    const angelegt = await importiereStarterAusruestung(
      db,
      tenant.id,
      waehleStarterAusruestung(body.reiseart, body.detailgrad)
    )
    return NextResponse.json({ success: true, data: { angelegt } })
  },
  { route: 'POST /api/onboarding', schema, role: 'admin' }
)
