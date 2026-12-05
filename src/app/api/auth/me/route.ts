import { NextRequest, NextResponse } from 'next/server'
import { getSession, clearAuthCookie } from '@/lib/auth'
import { userTokenVersion } from '@/lib/db/token-version'
import { canAccessSystemSettings, canManageStammdaten } from '@/lib/faehigkeiten'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisenderStammdaten } from '@/lib/db/mitreisende'
import { getUserById, getMitreisendeBerechtigungen } from '@/lib/db/users'
import { logger } from '@/lib/logger'

export async function GET(request: NextRequest) {
  try {
    const session = await getSession(request)
    if (!session) {
      return NextResponse.json({ success: false, user: null }, { status: 401 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const user = await getUserById(db, session.id)
    if (!user || userTokenVersion(user) !== session.tokenVersion) {
      return clearAuthCookie(NextResponse.json({ success: false, user: null }, { status: 401 }))
    }

    let permissions: string[] = []
    let personentyp: 'erwachsen' | 'kind' | null = null
    let gruppe_id: string | null = null

    if (user.mitreisender_id) {
      permissions = await getMitreisendeBerechtigungen(db, user.mitreisender_id)
      const stamm = await getMitreisenderStammdaten(db, user.mitreisender_id)
      if (stamm) {
        personentyp = stamm.personentyp
        gruppe_id = stamm.gruppe_id
      }
    }

    return NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        mitreisender_id: user.mitreisender_id,
        personentyp,
        gruppe_id,
        permissions,
        must_change_password: !!(user as { must_change_password?: number }).must_change_password,
        // Alt-Felder für ältere Clients – neue Clients prüfen Fähigkeiten selbst
        is_system_admin: canAccessSystemSettings(user),
        is_admin: canManageStammdaten(user),
      },
    })
  } catch (error) {
    logger.error('Me error', error, { route: '/api/auth/me' })
    return NextResponse.json({ success: false, user: null }, { status: 500 })
  }
}
