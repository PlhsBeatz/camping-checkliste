import { NextRequest, NextResponse } from 'next/server'
import { CloudflareEnv, getDB } from '@/lib/db/client'
import { getRastplatzById } from '@/lib/db/rastplaetze'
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
    const rastplatz = await getRastplatzById(db, id)
    if (!rastplatz) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    return NextResponse.json({ success: true, data: rastplatz })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/rastplaetze/[id]')
  }
}
