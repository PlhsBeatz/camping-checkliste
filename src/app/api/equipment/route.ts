import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getEquipmentItems } from '@/lib/db/equipment'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { logger } from '@/lib/logger'
import { serverError } from '@/lib/api-handler'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const items = await getEquipmentItems(db)
    return NextResponse.json({ success: true, data: items })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/equipment')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const env = process.env as unknown as CloudflareEnv
    const _db = await getDB(env)

    // Note: createEquipmentItem is not yet implemented in db/equipment.ts
    // This is a placeholder for future implementation
    logger.info('Create equipment item requested (nicht implementiert)', { route: '/api/equipment' })

    return NextResponse.json({ error: 'Not implemented' }, { status: 501 })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/equipment')
  }
}
