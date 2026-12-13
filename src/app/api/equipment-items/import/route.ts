import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zCount, zId, zIdList, zRequiredText, zText, zWeight } from '@/lib/api-handler'
import {
  ImportValidationError,
  importEquipment,
  listImports,
} from '@/lib/db/equipment-import'
import {
  EQUIPMENT_STATUS_VALUES,
  IMPORT_MAX_ROWS,
  MITREISENDEN_TYPEN,
} from '@/lib/equipment-import'
import { FAHRZEUGTYPEN } from '@/lib/transport-types'

const zRef = z.union([z.object({ id: zId }), z.object({ ref: z.number().int().min(0).max(5000) })])

const zItem = z.object({
  was: zRequiredText(300),
  kategorie: zRef,
  transport: zRef.nullable().optional(),
  einzelgewicht: zWeight.optional(),
  standard_anzahl: zCount.int().optional(),
  status: z.enum(EQUIPMENT_STATUS_VALUES).optional(),
  details: zText(5000).optional(),
  is_standard: z.boolean().optional(),
  erst_abreisetag_gepackt: z.boolean().optional(),
  mitreisenden_typ: z.enum(MITREISENDEN_TYPEN).optional(),
  standard_mitreisende: zIdList(200).optional(),
  tags: z.array(zRef).max(50).optional(),
  links: z.array(z.string().trim().url().max(2000)).max(20).optional(),
  anschaffungsdatum: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT')
    .nullable()
    .optional(),
})

const importSchema = z
  .object({
    quelle: zText(200).default(''),
    newHauptkategorien: z.array(z.object({ titel: zRequiredText(200) })).max(200),
    newKategorien: z
      .array(z.object({ titel: zRequiredText(200), hauptkategorie: zRef }))
      .max(IMPORT_MAX_ROWS),
    newTransportmittel: z
      .array(z.object({ name: zRequiredText(200), fahrzeugtyp: z.enum(FAHRZEUGTYPEN) }))
      .max(50),
    newTags: z.array(z.object({ titel: zRequiredText(100) })).max(IMPORT_MAX_ROWS),
    create: z.array(zItem).max(IMPORT_MAX_ROWS),
    update: z.array(zItem.extend({ id: zId })).max(IMPORT_MAX_ROWS),
  })
  .refine((b) => b.create.length + b.update.length > 0, 'Keine Zeilen zum Importieren')
  .refine(
    (b) => b.create.length + b.update.length <= IMPORT_MAX_ROWS,
    `Höchstens ${IMPORT_MAX_ROWS} Zeilen je Import`
  )

/** GET /api/equipment-items/import – letzte Importe (für „Rückgängig“), nur Admins */
export const GET = withAuth(
  async ({ db, tenant }) => {
    const data = await listImports(db, tenant.id)
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/equipment-items/import', role: 'admin' }
)

/**
 * POST /api/equipment-items/import – Ausrüstungsimport (#324), nur Admins.
 * Legt fehlende Stammdaten und alle Gegenstände in einem D1-Batch an.
 */
export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    try {
      const result = await importEquipment(db, tenant.id, body, userContext.userId)
      return NextResponse.json({ success: true, data: result }, { status: 201 })
    } catch (err) {
      if (err instanceof ImportValidationError) throw new ApiError(400, 'validation', err.message)
      throw err
    }
  },
  { route: 'POST /api/equipment-items/import', schema: importSchema, role: 'admin' }
)
