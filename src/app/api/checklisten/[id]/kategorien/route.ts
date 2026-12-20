import { NextResponse } from 'next/server'
import { createChecklisteKategorie } from '@/lib/db/checklisten'
import { ApiError, withAuth, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({ titel: zText(300).nullish() })

export const POST = withAuth<{ id: string }, typeof createSchema>(
  async ({ db, body, params, tenant }) => {
    const titel = body.titel ?? ''
    if (!titel) {
      return apiErrorResponse(400, 'validation', 'titel ist erforderlich')
    }
    const kid = await createChecklisteKategorie(db, tenant.id, params.id, titel)
    if (!kid) throw new ApiError(404, 'not_found', 'Checkliste nicht gefunden')
    return NextResponse.json({ success: true, id: kid }, { status: 201 })
  },
  { modul: 'checklisten', route: 'POST /api/checklisten/[id]/kategorien', schema: createSchema, role: 'admin' }
)
