import { NextResponse } from 'next/server'
import { listMitglieder } from '@/lib/db/mitgliedschaften'
import { withAuth } from '@/lib/api-handler'

// Mitglieder des aktiven Teams mit ihrer Rolle dort (#402); Rolle des Aufrufers aus userContext
export const GET = withAuth(
  async ({ db, tenant }) => {
    const users = await listMitglieder(db, tenant.id)
    return NextResponse.json({ success: true, users })
  },
  { route: 'GET /api/users', role: 'admin' }
)
