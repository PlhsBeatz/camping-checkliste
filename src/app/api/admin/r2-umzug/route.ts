import { NextResponse } from 'next/server'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { ApiError, withAuth } from '@/lib/api-handler'
import { requireManageBackups } from '@/lib/api-auth'
import { zaehleOffeneR2Umzuege, zieheR2DateienUm } from '@/lib/r2-umzug'

/**
 * Umzug der Bestandsdateien des aktiven Teams nach `m/<team>/…` (#407).
 *
 * GET  → Anzahl noch umzuziehender Dateien
 * POST → einen Stapel umziehen; der Client ruft wiederholt auf, bis `offen` 0 ist oder ein Lauf
 *        nichts mehr umzieht. Nur Inhaber (wie die Datensicherung).
 */
export const GET = withAuth(
  async ({ db, tenant }) => {
    const offen = await zaehleOffeneR2Umzuege(db, tenant.id)
    return NextResponse.json({ success: true, data: { offen } })
  },
  { route: 'GET /api/admin/r2-umzug', permission: requireManageBackups }
)

export const POST = withAuth(
  async ({ db, env, tenant }) => {
    // Roher Bucket: Altschlüssel stammen ausschließlich aus Datensätzen des Teams
    const bucket = await getCampingPhotosR2(env)
    if (!bucket) throw new ApiError(503, 'unavailable', 'CAMPING_PHOTOS ist nicht gebunden')
    const data = await zieheR2DateienUm(db, bucket, tenant.id)
    return NextResponse.json({ success: true, data })
  },
  { route: 'POST /api/admin/r2-umzug', permission: requireManageBackups }
)
