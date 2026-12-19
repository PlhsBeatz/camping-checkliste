import { NextResponse } from 'next/server'
import { resetChecklisteErledigt } from '@/lib/db/checklisten'
import { ApiError, withAuth } from '@/lib/api-handler'

export const POST = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const ok = await resetChecklisteErledigt(db, tenant.id, params.id)
    if (!ok) throw new ApiError(404, 'not_found', 'Checkliste nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'POST /api/checklisten/[id]/reset' }
)
