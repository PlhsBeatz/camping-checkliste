import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import {
  getEquipmentItem,
  createEquipmentItem,
  updateEquipmentItem,
  replaceEquipmentInVorlagen,
  replaceEquipmentInFuturePacklisten,
} from '@/lib/db/equipment'
import { applyEquipmentFaelligkeitDisposition } from '@/lib/db/wartung'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { legacyNull, withAuth, zCount, zIdList, zOptId, zText, zWeight } from '@/lib/api-handler'
import { z } from 'zod'
import { zMengenRegel, zMitreisendenTyp, zNullableDate, zTextList } from '@/lib/api-schemas'

const replaceSchema = z.object({
  source_id: zOptId.nullish().transform(legacyNull),
  /** Optional: Client-ID des Nachfolgers für Offline-Ersetzen */
  successor_id: zOptId.nullish().transform(legacyNull),
  replace_in_templates: z.boolean().nullish().transform(legacyNull),
  replace_in_future_packlists: z.boolean().nullish().transform(legacyNull),
  wartung_disposition: z.enum(['keep', 'transfer', 'archive_and_create']).nullish().transform(legacyNull),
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
})


export const POST = withAuth(
  async ({ db, body, tenant }) => {    if (!body.source_id || !body.was || !body.kategorie_id) {
      return NextResponse.json(
        { error: 'source_id, was und kategorie_id sind erforderlich' },
        { status: 400 }
      )
    }

    const source = await getEquipmentItem(db, tenant.id, body.source_id)
    if (!source) {
      return NextResponse.json({ error: 'Quell-Gegenstand nicht gefunden' }, { status: 404 })
    }

    const created = await createEquipmentItem(db, tenant.id, {
      id: typeof body.successor_id === 'string' && body.successor_id.trim()
        ? body.successor_id.trim()
        : undefined,
      was: body.was,
      kategorie_id: body.kategorie_id,
      transport_id: body.transport_id,
      einzelgewicht: body.einzelgewicht,
      standard_anzahl: body.standard_anzahl,
      status: body.status || 'Normal',
      details: body.details,
      is_standard: body.is_standard,
      erst_abreisetag_gepackt: body.erst_abreisetag_gepackt,
      mitreisenden_typ: body.mitreisenden_typ,
      standard_mitreisende: body.standard_mitreisende,
      in_pauschale_inbegriffen: body.in_pauschale_inbegriffen,
      mengenregel: body.mengenregel,
      tags: body.tags,
      links: body.links,
      anschaffungsdatum: body.anschaffungsdatum,
    })
    if (!created) {
      return NextResponse.json({ error: 'Nachfolger konnte nicht angelegt werden' }, { status: 500 })
    }

    const retired = await updateEquipmentItem(db, tenant.id, source.id, {
      status: 'Ausgemustert',
      ersetzt_durch_id: created.id,
    })
    if (!retired) {
      return NextResponse.json(
        { error: 'Nachfolger angelegt, Ausmustern des alten Eintrags fehlgeschlagen' },
        { status: 500 }
      )
    }

    const disposition = body.wartung_disposition ?? 'keep'
    const wartungOk = await applyEquipmentFaelligkeitDisposition(db, tenant.id, source.id, disposition, {
      successorId: created.id,
      successorAnschaffungsdatum: created.anschaffungsdatum,
    })
    if (!wartungOk) {
      return NextResponse.json(
        { error: 'Ersetzen gespeichert, Fälligkeiten konnten nicht angepasst werden' },
        { status: 500 }
      )
    }

    if (body.replace_in_templates !== false) {
      await replaceEquipmentInVorlagen(db, tenant.id, source.id, created.id)
    }

    if (body.replace_in_future_packlists !== false) {
      const vacationIds = await replaceEquipmentInFuturePacklisten(db, tenant.id, source.id, created.id)
      try {
        const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
        for (const vacationId of vacationIds) {
          await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
        }
      } catch {
        /* ohne Worker-Kontext */
      }
    }

    const successor = await getEquipmentItem(db, tenant.id, created.id)
    return NextResponse.json({
      success: true,
      data: { source: retired, successor: successor ?? created },
    })
  },
  { route: 'POST /api/equipment-items/replace', schema: replaceSchema, role: 'admin' }
)
