import { NextResponse } from 'next/server'
import { resetChecklisteErledigt } from '@/lib/db/checklisten'
import { withAuth } from '@/lib/api-handler'

export const POST = withAuth<{ id: string }>(
  async ({ db, params }) => {
    const ok = await resetChecklisteErledigt(db, params.id)
    if (!ok) {
      return NextResponse.json({ error: 'Zurücksetzen fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/checklisten/[id]/reset' }
)
