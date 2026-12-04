import { NextResponse } from 'next/server'
import { lookupWohnwagenKatalog } from '@/lib/db/transport'
import { withAuth, zText } from '@/lib/api-handler'
import { z } from 'zod'

const lookupQuery = z.object({
  hersteller: zText(200).optional(),
  modell: zText(200).optional(),
  baujahr: z.string().max(10).optional(),
})

/** GET /api/transport-vehicles/katalog-lookup?hersteller=&modell=&baujahr= */
export const GET = withAuth(
  async ({ db, query }) => {
    const hersteller = query.hersteller ?? ''
    const modell = query.modell ?? ''
    const baujahr = query.baujahr ? Number(query.baujahr) : null

    if (!hersteller || !modell) {
      return NextResponse.json(
        { success: false, error: 'hersteller und modell sind erforderlich' },
        { status: 400 }
      )
    }

    const match = await lookupWohnwagenKatalog(db, hersteller, modell, baujahr)
    if (!match) {
      return NextResponse.json({ success: true, data: null })
    }
    return NextResponse.json({
      success: true,
      data: {
        ...match,
        imageUrl: match.r2_object_key
          ? `/api/transport-vehicles/katalog/${encodeURIComponent(match.id)}/image`
          : null,
      },
    })
  },
  { route: 'GET /api/transport-vehicles/katalog-lookup', query: lookupQuery }
)
