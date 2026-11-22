import { NextRequest, NextResponse } from 'next/server'
import {
  getCampingplatzById,
  getCampingplatzFotos,
  getUrlaubCountForCampingplatz,
} from '@/lib/db/campingplaetze'
import { CloudflareEnv, getDB } from '@/lib/db/client'
import { requireAuth } from '@/lib/api-auth'
import { serverError } from '@/lib/api-handler'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const { id } = await context.params
    if (!id) {
      return NextResponse.json({ success: false, error: 'Fehlende ID' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const campingplatz = await getCampingplatzById(db, id)
    if (!campingplatz) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const fotos = await getCampingplatzFotos(db, id)
    const urlaube_zuordnungen = await getUrlaubCountForCampingplatz(db, id)
    return NextResponse.json({
      success: true,
      data: {
        campingplatz: { ...campingplatz, urlaube_zuordnungen },
        fotos,
      },
    })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/campingplaetze/[id]')
  }
}
