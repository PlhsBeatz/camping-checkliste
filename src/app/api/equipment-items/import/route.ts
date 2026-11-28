import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth, zCount, zId, zText, zWeight } from '@/lib/api-handler'
import { importEquipmentItems } from '@/lib/db/equipment'
import { CSV_IMPORT_MAX_ROWS, EQUIPMENT_STATUS_VALUES } from '@/lib/equipment-csv'

const importSchema = z.object({
  items: z
    .array(
      z.object({
        was: zText(300).min(1, 'Pflichtfeld'),
        kategorie_id: zId,
        einzelgewicht: zWeight.optional(),
        standard_anzahl: zCount.optional(),
        details: zText(5000).optional(),
        status: z.enum(EQUIPMENT_STATUS_VALUES).optional(),
      })
    )
    .min(1)
    .max(CSV_IMPORT_MAX_ROWS),
})

/** POST /api/equipment-items/import – CSV-Import der Ausrüstung (#257), nur Admins */
export const POST = withAuth(
  async ({ db, body }) => {
    const result = await importEquipmentItems(db, body.items)
    return NextResponse.json({ success: true, data: result }, { status: 201 })
  },
  { route: 'POST /api/equipment-items/import', schema: importSchema, role: 'admin' }
)
