import { NextRequest, NextResponse } from 'next/server'
import { getDB } from '@/lib/db/client'
import {
  getTransportVehicleFestgewichtManuell,
  getEquipmentItemsFestInstalliertByTransport,
} from '@/lib/db/transport'
import type { CloudflareEnv } from '@/lib/db/client'
import { requireAuth } from '@/lib/api-auth'
import { logger } from '@/lib/logger'

/**
 * GET /api/transport-vehicles/festgewicht?transportId=xxx
 * Liefert manuelle Festgewicht-Einträge und Ausrüstung "Fest Installiert" für ein Transportmittel
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const { searchParams } = new URL(request.url)
    const transportId = searchParams.get('transportId')
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    if (!transportId) {
      return NextResponse.json({ success: false, error: 'transportId erforderlich' }, { status: 400 })
    }

    const [manuell, equipment] = await Promise.all([
      getTransportVehicleFestgewichtManuell(db, transportId),
      getEquipmentItemsFestInstalliertByTransport(db, transportId)
    ])

    const festInstalliertSum = equipment.reduce((sum, e) => sum + (e.gesamtgewicht ?? 0), 0)

    return NextResponse.json({
      success: true,
      data: {
        manuell,
        equipment,
        festInstalliertSum
      }
    })
  } catch (error) {
    logger.error('Error in GET /api/transport-vehicles/festgewicht', error, { route: '/api/transport-vehicles/festgewicht' })
    return NextResponse.json(
      { success: false, error: 'Festgewicht konnte nicht geladen werden' },
      { status: 500 }
    )
  }
}
