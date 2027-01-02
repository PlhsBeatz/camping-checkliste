import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zId, zIdList } from '@/lib/api-handler'
import { zMitreisendenTyp } from '@/lib/api-schemas'
import { BULK_EQUIPMENT_MAX } from '@/lib/bulk-equipment'
import { BulkEquipmentError, bulkUpdateEquipment } from '@/lib/db/equipment-bulk'
import { EQUIPMENT_STATUS_VALUES } from '@/lib/equipment-import'

const batchUpdateSchema = z.object({
  itemIds: zIdList(BULK_EQUIPMENT_MAX).min(1),
  /** Nur enthaltene Felder werden geändert */
  patch: z
    .strictObject({
      kategorie_id: zId.optional(),
      transport_id: zId.nullable().optional(),
      status: z.enum(EQUIPMENT_STATUS_VALUES).optional(),
      is_standard: z.boolean().optional(),
      erst_abreisetag_gepackt: z.boolean().optional(),
      mitreisenden_typ: zMitreisendenTyp.optional(),
      standard_mitreisende: zIdList(200).optional(),
      tags_add: zIdList(200).optional(),
      tags_remove: zIdList(200).optional(),
    })
    .refine((p) => Object.values(p).some((v) => v !== undefined), 'Mindestens ein Feld wählen')
    .refine(
      (p) => p.standard_mitreisende === undefined || p.mitreisenden_typ === 'ausgewaehlte',
      'Personen nur bei „Bestimmte Personen“'
    ),
  /** Beim Ausmustern: offene Fälligkeiten behalten (Vorgabe) oder archivieren */
  wartung_disposition: z.enum(['keep', 'archive']).optional(),
})

/** PATCH /api/equipment-items/batch-update – gewählte Felder mehrerer Gegenstände ändern, nur Admins */
export const PATCH = withAuth(
  async ({ db, body, tenant }) => {
    const total = new Set(body.itemIds).size
    try {
      const updated = await bulkUpdateEquipment(db, tenant.id, body.itemIds, body.patch, {
        faelligkeitenArchivieren: body.wartung_disposition === 'archive',
      })
      return NextResponse.json({ success: true, data: { updated, failed: total - updated, total } })
    } catch (err) {
      if (err instanceof BulkEquipmentError) throw new ApiError(400, 'validation', err.message)
      throw err
    }
  },
  { route: 'PATCH /api/equipment-items/batch-update', schema: batchUpdateSchema, role: 'admin' }
)
