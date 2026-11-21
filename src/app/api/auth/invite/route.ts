import { NextRequest, NextResponse } from 'next/server'
import { isAdminRole } from '@/lib/auth'
import { requireAuth } from '@/lib/api-auth'
import { getDB, createInvitation, CloudflareEnv } from '@/lib/db'
import { logger } from '@/lib/logger'

export async function POST(request: NextRequest) {
  try {
    // Rolle aus der DB (userContext), nicht aus dem JWT – sonst behält ein herabgestufter Admin seine Rechte
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    if (!isAdminRole(auth.userContext.role)) {
      return NextResponse.json(
        { success: false, error: 'Nur Administratoren können Einladungen erstellen' },
        { status: 403 }
      )
    }

    const body = (await request.json()) as {
      mitreisenderId?: string
      role?: 'admin' | 'standard'
    }
    const { mitreisenderId, role } = body

    if (!mitreisenderId || !role || !['admin', 'standard'].includes(role)) {
      return NextResponse.json(
        { success: false, error: 'mitreisenderId und role (admin|standard) erforderlich' },
        { status: 400 }
      )
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const mitreisender = await db
      .prepare('SELECT user_id FROM mitreisende WHERE id = ?')
      .bind(mitreisenderId)
      .first<{ user_id: string | null }>()
    if (mitreisender?.user_id) {
      return NextResponse.json(
        { success: false, error: 'Dieser Mitreisende hat bereits einen zugeordneten Benutzer' },
        { status: 400 }
      )
    }

    const invite = await createInvitation(db, mitreisenderId, role, auth.userContext.userId)
    if (!invite) {
      return NextResponse.json(
        { success: false, error: 'Einladung konnte nicht erstellt werden' },
        { status: 500 }
      )
    }

    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
    const proto = request.headers.get('x-forwarded-proto') ?? (host?.includes('localhost') ? 'http' : 'https')
    const baseUrl = host ? `${proto}://${host}` : (process.env.NEXT_PUBLIC_APP_URL ?? '')
    const link = `${baseUrl}/einladung/${invite.token}`

    return NextResponse.json({
      success: true,
      inviteId: invite.id,
      token: invite.token,
      link,
    })
  } catch (error) {
    logger.error('Invite error', error, { route: '/api/auth/invite' })
    return NextResponse.json(
      { success: false, error: 'Fehler beim Erstellen der Einladung' },
      { status: 500 }
    )
  }
}
