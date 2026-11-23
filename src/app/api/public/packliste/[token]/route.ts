import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { findActiveShareLink } from '@/lib/db/share-links'
import { getVacation } from '@/lib/db/vacations'
import { getPackingItems } from '@/lib/db/packing'
import { toReadonlyPackliste } from '@/lib/packliste-readonly'
import { serverError } from '@/lib/api-handler'

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
}

/**
 * GET /api/public/packliste/[token] – öffentliche Nur-Lese-Packliste (#257).
 * Ohne Login; Zugriff nur mit gültigem, nicht widerrufenem Token. Liefert nur
 * Titel, Zeitraum und Einträge (keine IDs, Gewichte, Buchungsdaten).
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const link = await findActiveShareLink(db, token)
    if (!link) {
      return NextResponse.json(
        { success: false, error: 'Link ungültig oder widerrufen' },
        { status: 404, headers: NO_STORE_HEADERS }
      )
    }
    const vacation = await getVacation(db, link.urlaub_id)
    if (!vacation) {
      return NextResponse.json(
        { success: false, error: 'Link ungültig oder widerrufen' },
        { status: 404, headers: NO_STORE_HEADERS }
      )
    }
    const items = await getPackingItems(db, vacation.id)
    return NextResponse.json(
      { success: true, data: toReadonlyPackliste(vacation, items) },
      { headers: NO_STORE_HEADERS }
    )
  } catch (error) {
    return serverError(error, 'GET /api/public/packliste/[token]')
  }
}
