import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth, zId } from '@/lib/api-handler'
import { bulkRestoreEquipment } from '@/lib/db/equipment-bulk'
import { meldePacklistenAenderung } from '@/lib/packing-notify'

const batchRestoreSchema = z.object({ loeschungId: zId })

/** POST /api/equipment-items/batch-restore – Mehrfachlöschung rückgängig machen, nur Admins */
export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const { wiederhergestellt, urlaubIds } = await bulkRestoreEquipment(db, tenant.id, body.loeschungId)
    await meldePacklistenAenderung(tenant.id, urlaubIds)
    return NextResponse.json({ success: true, data: { restored: wiederhergestellt } })
  },
  { route: 'POST /api/equipment-items/batch-restore', schema: batchRestoreSchema, role: 'admin' }
)
