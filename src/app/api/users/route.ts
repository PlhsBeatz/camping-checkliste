import { NextRequest, NextResponse } from 'next/server'
import { getDB, getUsers, CloudflareEnv } from '@/lib/db'
import { isAdminRole } from '@/lib/auth'
import { requireAuth } from '@/lib/api-auth'
import { logger } from '@/lib/logger'

export async function GET(request: NextRequest) {
  try {
    // Rolle aus der DB (userContext), nicht aus dem JWT
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    if (!isAdminRole(auth.userContext.role)) {
      return NextResponse.json(
        { success: false, error: 'Nur Administratoren können Benutzer auflisten' },
        { status: 403 }
      )
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const users = await getUsers(db)
    return NextResponse.json({ success: true, users })
  } catch (error) {
    logger.error('Users list error', error, { route: '/api/users' })
    return NextResponse.json(
      { success: false, error: 'Fehler beim Laden der Benutzer' },
      { status: 500 }
    )
  }
}
