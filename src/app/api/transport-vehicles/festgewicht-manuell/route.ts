import { NextRequest, NextResponse } from 'next/server'
import { getDB } from '@/lib/db/client'
import {
  createTransportVehicleFestgewichtManuell,
  updateTransportVehicleFestgewichtManuell,
  deleteTransportVehicleFestgewichtManuell,
} from '@/lib/db/transport'
import type { CloudflareEnv } from '@/lib/db/client'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { logger } from '@/lib/logger'
import { z } from 'zod'
import { parseJsonBody, zOptId, zText, zWeight } from '@/lib/api-handler'

const createSchema = z.object({ transportId: zOptId.default(''), titel: zText(200).default(''), gewicht: zWeight })

const updateSchema = z.object({ id: zOptId.default(''), titel: zText(200).default(''), gewicht: zWeight })


/**
 * POST /api/transport-vehicles/festgewicht-manuell
 * Erstellen eines manuellen Festgewicht-Eintrags
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, createSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const { transportId, titel, gewicht } = body
    if (!transportId || !titel?.trim()) {
      return NextResponse.json(
        { success: false, error: 'transportId und titel erforderlich' },
        { status: 400 }
      )
    }
    const w = typeof gewicht === 'number' ? gewicht : parseFloat(String(gewicht ?? 0))
    if (isNaN(w) || w < 0) {
      return NextResponse.json(
        { success: false, error: 'Gewicht muss >= 0 sein' },
        { status: 400 }
      )
    }

    const id = await createTransportVehicleFestgewichtManuell(db, transportId, titel.trim(), w)
    if (!id) {
      return NextResponse.json({ success: false, error: 'Fehler beim Erstellen' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: { id } })
  } catch (error) {
    logger.error('Error in POST festgewicht-manuell', error, { route: '/api/transport-vehicles/festgewicht-manuell' })
    return NextResponse.json(
      { success: false, error: 'Interner Fehler' },
      { status: 500 }
    )
  }
}

/**
 * PUT /api/transport-vehicles/festgewicht-manuell
 * Aktualisieren eines manuellen Festgewicht-Eintrags
 */
export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, updateSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const { id, titel, gewicht } = body
    if (!id || !titel?.trim()) {
      return NextResponse.json({ success: false, error: 'id und titel erforderlich' }, { status: 400 })
    }
    const w = typeof gewicht === 'number' ? gewicht : parseFloat(String(gewicht ?? 0))
    if (isNaN(w) || w < 0) {
      return NextResponse.json(
        { success: false, error: 'Gewicht muss >= 0 sein' },
        { status: 400 }
      )
    }

    const success = await updateTransportVehicleFestgewichtManuell(db, id, titel.trim(), w)
    if (!success) {
      return NextResponse.json({ success: false, error: 'Fehler beim Aktualisieren' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Error in PUT festgewicht-manuell', error, { route: '/api/transport-vehicles/festgewicht-manuell' })
    return NextResponse.json(
      { success: false, error: 'Interner Fehler' },
      { status: 500 }
    )
  }
}

/**
 * DELETE /api/transport-vehicles/festgewicht-manuell?id=xxx
 */
export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    if (!id) {
      return NextResponse.json({ success: false, error: 'id erforderlich' }, { status: 400 })
    }

    const success = await deleteTransportVehicleFestgewichtManuell(db, id)
    if (!success) {
      return NextResponse.json({ success: false, error: 'Fehler beim Löschen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Error in DELETE festgewicht-manuell', error, { route: '/api/transport-vehicles/festgewicht-manuell' })
    return NextResponse.json(
      { success: false, error: 'Interner Fehler' },
      { status: 500 }
    )
  }
}
