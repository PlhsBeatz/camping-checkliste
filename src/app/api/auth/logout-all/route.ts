import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { clearAuthCookie } from '@/lib/auth'
import { requireAuth } from '@/lib/api-auth'
import { bumpTokenVersion } from '@/lib/db/token-version'
import { logger } from '@/lib/logger'

/** Auf allen Geräten abmelden: token_version hochzählen und eigenes Cookie löschen */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    await bumpTokenVersion(db, auth.userContext.userId)

    return clearAuthCookie(NextResponse.json({ success: true }))
  } catch (error) {
    logger.error('Logout-all error', error, { route: '/api/auth/logout-all' })
    return NextResponse.json(
      { success: false, error: 'Abmelden auf allen Geräten fehlgeschlagen' },
      { status: 500 }
    )
  }
}
