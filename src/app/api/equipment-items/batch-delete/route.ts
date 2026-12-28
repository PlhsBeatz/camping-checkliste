import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth, zId, zIdList } from '@/lib/api-handler'
import { BULK_EQUIPMENT_MAX } from '@/lib/bulk-equipment'
import { bulkDeleteEquipment } from '@/lib/db/equipment-bulk'
import { meldePacklistenAenderung } from '@/lib/packing-notify'

const batchDeleteSchema = z.object({
  itemIds: zIdList(BULK_EQUIPMENT_MAX).min(1),
  /** Vom Client vergeben – damit lässt sich die Löschung rückgängig machen, auch aus der Offline-Queue */
  loeschungId: zId,
})

/** POST /api/equipment-items/batch-delete – mehrere Gegenstände löschen (mit Rückgängig), nur Admins */
export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const { geloescht, urlaubIds } = await bulkDeleteEquipment(db, tenant.id, body.itemIds, body.loeschungId)
    await meldePacklistenAenderung(tenant.id, urlaubIds)
    // Schon gelöschte zählen wie erledigt (die Offline-Queue wiederholt Löschungen)
    return NextResponse.json({ success: true, data: { deleted: geloescht } })
  },
  { route: 'POST /api/equipment-items/batch-delete', schema: batchDeleteSchema, role: 'admin' }
)
