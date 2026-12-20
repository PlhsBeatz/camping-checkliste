import { NextResponse } from 'next/server'
import {
  getTransportVehicleFestgewichtManuell,
  getEquipmentItemsFestInstalliertByTransport,
} from '@/lib/db/transport'
import { withAuth, zOptId, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const festgewichtQuery = z.object({ transportId: zOptId.optional() })

/**
 * GET /api/transport-vehicles/festgewicht?transportId=xxx
 * Liefert manuelle Festgewicht-Einträge und Ausrüstung "Fest Installiert" für ein Transportmittel
 */
export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const transportId = query.transportId

    if (!transportId) {
      return apiErrorResponse(400, 'validation', 'transportId erforderlich')
    }

    const [manuell, equipment] = await Promise.all([
      getTransportVehicleFestgewichtManuell(db, tenant.id, transportId),
      getEquipmentItemsFestInstalliertByTransport(db, tenant.id, transportId)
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
  },
  { route: 'GET /api/transport-vehicles/festgewicht', query: festgewichtQuery }
)
