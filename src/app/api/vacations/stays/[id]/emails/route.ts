import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { requireAuth } from '@/lib/api-auth'
import { getEmailsForStay } from '@/lib/booking-db'
import { serverError } from '@/lib/api-handler'

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const { id: stayId } = await params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const emails = await getEmailsForStay(db, stayId)
    return NextResponse.json({ success: true, data: emails })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/vacations/stays/[id]/emails')
  }
}
