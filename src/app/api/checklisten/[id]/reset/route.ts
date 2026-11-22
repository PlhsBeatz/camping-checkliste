import { NextRequest, NextResponse } from 'next/server'
import { resetChecklisteErledigt } from '@/lib/db/checklisten'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { requireAuth } from '@/lib/api-auth'
import { serverError } from '@/lib/api-handler'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { id } = await params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const ok = await resetChecklisteErledigt(db, id)
    if (!ok) {
      return NextResponse.json({ error: 'Zurücksetzen fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/checklisten/[id]/reset')
  }
}
