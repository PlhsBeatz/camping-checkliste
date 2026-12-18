import { NextResponse } from 'next/server'
import { ApiError, withAuth } from '@/lib/api-handler'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { ermittleSpeicher } from '@/lib/betrieb/speicher'

/** Betriebsbereich (#410): Speicher des Teams in R2 neu ermitteln und am Team ablegen */
export const POST = withAuth<{ id: string }>(
  async ({ db, env, params }) => {
    const bucket = await getCampingPhotosR2(env)
    if (!bucket) throw new ApiError(503, 'unavailable', 'Dateispeicher nicht verfügbar')
    const ergebnis = await ermittleSpeicher(db, bucket, params.id)
    if (!ergebnis) throw new ApiError(404, 'not_found', 'Team nicht gefunden')
    return NextResponse.json({ success: true, data: ergebnis })
  },
  { route: 'POST /api/betrieb/mandanten/[id]/speicher', operator: true }
)
