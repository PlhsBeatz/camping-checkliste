import { NextResponse } from 'next/server'
import {
  createTransportVehicleFestgewichtManuell,
  updateTransportVehicleFestgewichtManuell,
  deleteTransportVehicleFestgewichtManuell,
} from '@/lib/db/transport'
import { z } from 'zod'
import { withAuth, zOptId, zText, zWeight } from '@/lib/api-handler'

const createSchema = z.object({ transportId: zOptId.default(''), titel: zText(200).default(''), gewicht: zWeight })

const updateSchema = z.object({ id: zOptId.default(''), titel: zText(200).default(''), gewicht: zWeight })

const idQuery = z.object({ id: zOptId.optional() })

/**
 * POST /api/transport-vehicles/festgewicht-manuell
 * Erstellen eines manuellen Festgewicht-Eintrags
 */
export const POST = withAuth(
  async ({ db, body }) => {
    const { transportId, titel, gewicht } = body
    if (!transportId || !titel) {
      return NextResponse.json(
        { success: false, error: 'transportId und titel erforderlich' },
        { status: 400 }
      )
    }

    const id = await createTransportVehicleFestgewichtManuell(db, transportId, titel, gewicht)
    if (!id) {
      return NextResponse.json({ success: false, error: 'Fehler beim Erstellen' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: { id } })
  },
  { route: 'POST /api/transport-vehicles/festgewicht-manuell', schema: createSchema, role: 'admin' }
)

/**
 * PUT /api/transport-vehicles/festgewicht-manuell
 * Aktualisieren eines manuellen Festgewicht-Eintrags
 */
export const PUT = withAuth(
  async ({ db, body }) => {
    const { id, titel, gewicht } = body
    if (!id || !titel) {
      return NextResponse.json({ success: false, error: 'id und titel erforderlich' }, { status: 400 })
    }

    const success = await updateTransportVehicleFestgewichtManuell(db, id, titel, gewicht)
    if (!success) {
      return NextResponse.json({ success: false, error: 'Fehler beim Aktualisieren' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/transport-vehicles/festgewicht-manuell', schema: updateSchema, role: 'admin' }
)

/**
 * DELETE /api/transport-vehicles/festgewicht-manuell?id=xxx
 */
export const DELETE = withAuth(
  async ({ db, query }) => {
    const id = query.id

    if (!id) {
      return NextResponse.json({ success: false, error: 'id erforderlich' }, { status: 400 })
    }

    const success = await deleteTransportVehicleFestgewichtManuell(db, id)
    if (!success) {
      return NextResponse.json({ success: false, error: 'Fehler beim Löschen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/transport-vehicles/festgewicht-manuell', query: idQuery, role: 'admin' }
)
