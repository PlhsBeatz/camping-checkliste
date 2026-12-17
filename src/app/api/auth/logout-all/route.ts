import { NextResponse } from 'next/server'
import { clearAuthCookie } from '@/lib/auth'
import { bumpTokenVersion } from '@/lib/db/token-version'
import { withAuth } from '@/lib/api-handler'

/** Auf allen Geräten abmelden: token_version hochzählen und eigenes Cookie löschen */
export const POST = withAuth(
  async ({ db, userContext }) => {
    await bumpTokenVersion(db, userContext.userId)
    return clearAuthCookie(NextResponse.json({ success: true }))
  },
  { route: 'POST /api/auth/logout-all', gast: true }
)
