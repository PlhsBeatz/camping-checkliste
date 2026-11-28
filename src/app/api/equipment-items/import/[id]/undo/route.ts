import { NextResponse } from 'next/server'
import { ApiError, withAuth } from '@/lib/api-handler'
import { ImportValidationError, undoImport } from '@/lib/db/equipment-import'

/** POST /api/equipment-items/import/[id]/undo – kompletten Import rückgängig machen (#324) */
export const POST = withAuth<{ id: string }>(
  async ({ db, params }) => {
    try {
      const result = await undoImport(db, params.id)
      if (!result) throw new ApiError(404, 'Import nicht gefunden')
      return NextResponse.json({ success: true, data: result })
    } catch (err) {
      if (err instanceof ImportValidationError) throw new ApiError(409, err.message)
      throw err
    }
  },
  { route: 'POST /api/equipment-items/import/[id]/undo', role: 'admin' }
)
