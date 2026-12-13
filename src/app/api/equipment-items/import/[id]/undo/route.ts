import { NextResponse } from 'next/server'
import { ApiError, withAuth } from '@/lib/api-handler'
import { ImportValidationError, undoImport } from '@/lib/db/equipment-import'

/** POST /api/equipment-items/import/[id]/undo – kompletten Import rückgängig machen (#324) */
export const POST = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    try {
      const result = await undoImport(db, tenant.id, params.id)
      if (!result) throw new ApiError(404, 'not_found', 'Import nicht gefunden')
      return NextResponse.json({ success: true, data: result })
    } catch (err) {
      if (err instanceof ImportValidationError) throw new ApiError(409, 'conflict', err.message)
      throw err
    }
  },
  { route: 'POST /api/equipment-items/import/[id]/undo', role: 'admin' }
)
