import { NextResponse } from 'next/server'
import { ApiError, withAuth } from '@/lib/api-handler'
import { fordereLoeschungAn, nimmLoeschungZurueck } from '@/lib/betrieb/mandanten'
import { todayInAppTimezone } from '@/lib/app-timezone'

/** Betriebsbereich (#410): Team zur Löschung vormerken (sofort gesperrt, endgültig nach Frist) */
export const POST = withAuth<{ id: string }>(
  async ({ db, params, betreiber }) => {
    const mandant = await fordereLoeschungAn(db, betreiber, params.id, todayInAppTimezone())
    if (!mandant) throw new ApiError(404, 'not_found', 'Team nicht gefunden')
    return NextResponse.json({ success: true, data: mandant })
  },
  { route: 'POST /api/betrieb/mandanten/[id]/loeschung', operator: true }
)

/** Vorgemerkte Löschung zurücknehmen – das Team bleibt gesperrt */
export const DELETE = withAuth<{ id: string }>(
  async ({ db, params, betreiber }) => {
    const mandant = await nimmLoeschungZurueck(db, betreiber, params.id)
    if (!mandant) throw new ApiError(404, 'not_found', 'Team nicht gefunden')
    return NextResponse.json({ success: true, data: mandant })
  },
  { route: 'DELETE /api/betrieb/mandanten/[id]/loeschung', operator: true }
)
