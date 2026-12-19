import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth } from '@/lib/api-handler'
import { apiNutzungMonat } from '@/lib/db/api-nutzung'
import { ladeNutzungAllerTeams } from '@/lib/betrieb/nutzung'

const query = z.object({ monat: z.string().regex(/^\d{4}-\d{2}$/).optional() })

/** Betriebsbereich (#255): Nutzung der Fremd-API-Module aller Teams im Monat, mit Kontingenten */
export const GET = withAuth(
  async ({ db, query }) => {
    const monat = query.monat ?? apiNutzungMonat()
    return NextResponse.json({ success: true, data: { monat, zeilen: await ladeNutzungAllerTeams(db, monat) } })
  },
  { route: 'GET /api/betrieb/nutzung', operator: true, query }
)
