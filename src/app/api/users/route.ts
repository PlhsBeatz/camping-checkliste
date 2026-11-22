import { NextResponse } from 'next/server'
import { getUsers } from '@/lib/db/users'
import { withAuth } from '@/lib/api-handler'

// Rolle aus der DB (userContext), nicht aus dem JWT
export const GET = withAuth(
  async ({ db }) => {
    const users = await getUsers(db)
    return NextResponse.json({ success: true, users })
  },
  { route: 'GET /api/users', role: 'admin' }
)
