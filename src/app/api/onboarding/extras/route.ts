import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth } from '@/lib/api-handler'
import { bestaetigeGewichte, blendeExtrasAus, ladeExtras, speichereFunktionen } from '@/lib/db/einrichtung-extras'
import { canManageModule, canManageStammdaten } from '@/lib/faehigkeiten'
import { MODULE } from '@/lib/module'

const umgebung = (env: unknown) => ({ ...process.env, ...(env as Record<string, unknown>) })

/** Extras des Einrichtungsassistenten: gültige Schritte, Haushalt und einschaltbare Module */
export const GET = withAuth(
  async ({ db, env, userContext }) =>
    NextResponse.json({ success: true, data: await ladeExtras(db, userContext, umgebung(env)) }),
  { route: 'GET /api/onboarding/extras', role: 'admin' }
)

const schema = z.discriminatedUnion('aktion', [
  z.object({ aktion: z.literal('funktionen'), module: z.array(z.enum(MODULE)).max(MODULE.length) }),
  /** Karte auf „Heute“ ausblenden – gilt nur für das eigene Konto */
  z.object({ aktion: z.literal('ausblenden') }),
  z.object({ aktion: z.literal('gewichteBestaetigen') }),
])

/**
 * `funktionen` nur für Inhaber, `gewichteBestaetigen` für alle mit Stammdaten-Recht, `ausblenden` für jede
 * Person. Heimatadresse, Einladung und Urlaub speichert der Assistent über deren eigene Routen.
 */
export const POST = withAuth(
  async ({ db, env, body, userContext }) => {
    if (body.aktion === 'ausblenden') {
      await blendeExtrasAus(db, userContext)
    } else if (body.aktion === 'gewichteBestaetigen') {
      if (!canManageStammdaten(userContext)) throw new ApiError(403, 'forbidden')
      await bestaetigeGewichte(db, userContext.mandantId)
    } else {
      if (!canManageModule(userContext)) throw new ApiError(403, 'forbidden')
      await speichereFunktionen(db, userContext, body.module, umgebung(env))
    }
    return NextResponse.json({ success: true, data: { gespeichert: true } })
  },
  { route: 'POST /api/onboarding/extras', schema }
)
