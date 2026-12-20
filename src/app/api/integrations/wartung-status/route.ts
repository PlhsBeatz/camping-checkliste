import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getWartungStatusForIntegration } from '@/lib/db/wartung'
import { requireIntegrationAuth } from '@/lib/integration-auth'
import { serverError } from '@/lib/api-handler'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireIntegrationAuth(request, { modul: 'wartung' })
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    // Team des Tokens (#403)
    const data = await getWartungStatusForIntegration(db, auth.mandantId)
    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/integrations/wartung-status')
  }
}
