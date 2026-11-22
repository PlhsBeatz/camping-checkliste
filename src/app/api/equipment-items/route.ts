import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import {
  getEquipmentItems,
  getEquipmentItem,
  createEquipmentItem,
  updateEquipmentItem,
  deleteEquipmentItem,
  replaceTemporaryWithEquipmentInFuturePacklisten,
} from '@/lib/db/equipment'
import { getTagsForEquipment, getAllTagsForEquipment } from '@/lib/db/tags'
import { applyEquipmentFaelligkeitDisposition } from '@/lib/db/wartung'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { legacyNull, parseJsonBody, serverError, zCount, zIdList, zOptId, zText, zWeight } from '@/lib/api-handler'
import { z } from 'zod'
import { zMengenRegel, zMitreisendenTyp, zNullableDate, zTextList } from '@/lib/api-schemas'

const equipmentFields = {
  was: zText(300).nullish().transform(legacyNull),
  kategorie_id: zOptId.nullish().transform(legacyNull),
  transport_id: zOptId.nullish(),
  einzelgewicht: zWeight.nullish().transform(legacyNull),
  standard_anzahl: zCount.nullish().transform(legacyNull),
  status: zText(50).nullish().transform(legacyNull),
  details: zText(5000).nullish().transform(legacyNull),
  is_standard: z.boolean().nullish().transform(legacyNull),
  erst_abreisetag_gepackt: z.boolean().nullish().transform(legacyNull),
  mitreisenden_typ: zMitreisendenTyp.nullish().transform(legacyNull),
  standard_mitreisende: zIdList(200).nullish().transform(legacyNull),
  in_pauschale_inbegriffen: z.boolean().nullish().transform(legacyNull),
  mengenregel: zMengenRegel.nullish(),
  tags: zIdList(200).nullish().transform(legacyNull),
  links: zTextList(50, 2000).nullish().transform(legacyNull),
  anschaffungsdatum: zNullableDate,
  ausgemustert_am: zNullableDate,
  ersetzt_durch_id: zOptId.nullish(),
  wartung_disposition: z.enum(['keep', 'archive']).nullish().transform(legacyNull),
}

const postSchema = z.object({
  ...equipmentFields,
  /** Optional: Client-ID für Offline-Anlegen */
  id: zOptId.nullish().transform(legacyNull),
  /** Temp→Ausrüstung: auf zukünftigen Packlisten tauschen */
  replace_temp_in_future_packlists: z.boolean().nullish().transform(legacyNull),
  /** Originalname der temporären Einträge (Match), falls umbenannt */
  temp_match_was: zText(300).nullish().transform(legacyNull),
  /** Original-Kategorie der temporären Einträge (Match) */
  temp_match_kategorie_id: zOptId.nullish().transform(legacyNull),
})

const putSchema = z.object({ ...equipmentFields, id: zOptId.default('') })


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (id) {
      // Get single equipment item with tags
      const item = await getEquipmentItem(db, id)
      if (!item) {
        return NextResponse.json({ error: 'Equipment item not found' }, { status: 404 })
      }
      
      // Load tags for this item
      const tags = await getTagsForEquipment(db, id)
      item.tags = tags
      
      return NextResponse.json({ success: true, data: item })
    } else {
      // Get all equipment items with tags (Batch-Loading)
      const items = await getEquipmentItems(db)
      const tagsMap = await getAllTagsForEquipment(db)
      for (const item of items) {
        item.tags = tagsMap.get(item.id) || []
      }
      const res = NextResponse.json({ success: true, data: items })
      // Cache am Edge (Worker) – reduziert CPU/Memory, vermeidet Error 1102
      res.headers.set(
        'Cache-Control',
        'public, max-age=300, s-maxage=300, stale-while-revalidate=600'
      )
      return res
    }
  } catch (error: unknown) {
    return serverError(error, 'GET /api/equipment-items')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, postSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const {
      id: clientId,
      was,
      kategorie_id,
      transport_id,
      einzelgewicht,
      standard_anzahl,
      status,
      details,
      is_standard,
      erst_abreisetag_gepackt,
      mitreisenden_typ,
      standard_mitreisende,
      in_pauschale_inbegriffen,
      mengenregel,
      tags,
      links,
      anschaffungsdatum,
      ausgemustert_am,
      replace_temp_in_future_packlists,
      temp_match_was,
      temp_match_kategorie_id,
    } = body

    if (!was || !kategorie_id) {
      return NextResponse.json({ 
        error: 'was and kategorie_id are required' 
      }, { status: 400 })
    }

    const item = await createEquipmentItem(db, {
      id: typeof clientId === 'string' && clientId.trim() ? clientId.trim() : undefined,
      was,
      kategorie_id,
      transport_id,
      einzelgewicht,
      standard_anzahl,
      status,
      details,
      is_standard,
      erst_abreisetag_gepackt,
      mitreisenden_typ,
      standard_mitreisende,
      in_pauschale_inbegriffen,
      mengenregel,
      tags,
      links,
      anschaffungsdatum,
      ausgemustert_am,
    })

    if (!item) {
      return NextResponse.json({ 
        error: 'Failed to create equipment item' 
      }, { status: 500 })
    }

    if (replace_temp_in_future_packlists === true) {
      const matchWas = String(temp_match_was ?? was).trim()
      const matchKat = String(temp_match_kategorie_id ?? kategorie_id).trim()
      if (matchWas && matchKat) {
        const vacationIds = await replaceTemporaryWithEquipmentInFuturePacklisten(
          db,
          matchWas,
          matchKat,
          item.id
        )
        if (vacationIds.length > 0) {
          try {
            const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
            for (const vacationId of vacationIds) {
              await notifyPackingSyncChange(cfEnv, vacationId)
            }
          } catch {
            /* ohne Worker-Kontext */
          }
        }
      }
    }

    return NextResponse.json({ success: true, data: item }, { status: 201 })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/equipment-items')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, putSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const {
      id,
      was,
      kategorie_id,
      transport_id,
      einzelgewicht,
      standard_anzahl,
      status,
      details,
      is_standard,
      erst_abreisetag_gepackt,
      mitreisenden_typ,
      standard_mitreisende,
      in_pauschale_inbegriffen,
      mengenregel,
      tags,
      links,
      anschaffungsdatum,
      ausgemustert_am,
      wartung_disposition,
    } = body

    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 })
    }

    const existing = await getEquipmentItem(db, id)
    const item = await updateEquipmentItem(db, id, {
      was,
      kategorie_id,
      transport_id,
      einzelgewicht,
      standard_anzahl,
      status,
      details,
      is_standard,
      erst_abreisetag_gepackt,
      mitreisenden_typ,
      standard_mitreisende,
      in_pauschale_inbegriffen,
      mengenregel,
      tags,
      links,
      anschaffungsdatum,
      ausgemustert_am,
    })

    if (!item) {
      return NextResponse.json({ 
        error: 'Failed to update equipment item' 
      }, { status: 500 })
    }

    if (
      existing &&
      existing.status !== 'Ausgemustert' &&
      item.status === 'Ausgemustert' &&
      (wartung_disposition === 'keep' || wartung_disposition === 'archive')
    ) {
      const ok = await applyEquipmentFaelligkeitDisposition(db, id, wartung_disposition)
      if (!ok) {
        return NextResponse.json(
          { error: 'Gegenstand gespeichert, Fälligkeiten konnten nicht angepasst werden' },
          { status: 500 }
        )
      }
    }

    return NextResponse.json({ success: true, data: item })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/equipment-items')
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 })
    }

    const success = await deleteEquipmentItem(db, id)

    if (!success) {
      return NextResponse.json({ 
        error: 'Failed to delete equipment item' 
      }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/equipment-items')
  }
}
