import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { z } from 'zod'
import { getTeamR2, type CloudflareEnv } from '@/lib/db/client'
import { recalculateAllOptimierungFaelligkeiten } from '@/lib/db/optimierungen'
import { entferneVerwaisteMailOriginale, mailOriginaleDesUrlaubs } from '@/lib/booking-mail-loeschen'
import { getVacations, createVacation, updateVacation, deleteVacation } from '@/lib/db/vacations'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { refreshAllIcalCachesSafe } from '@/lib/integration-ical'
import { sichtbareUrlaube } from '@/lib/vacation-access'
import { ApiError, withAuth, zDate, zId, zOptionalDate, zText } from '@/lib/api-handler'

const ansichtSchema = z.enum(['packliste', 'alles']).nullable().optional()

const vacationFields = {
  titel: zText(200).optional(),
  startdatum: zDate.optional(),
  abfahrtdatum: zOptionalDate,
  enddatum: zDate.optional(),
  reiseziel_name: zText(300).optional(),
  reiseziel_adresse: zText(500).nullable().optional(),
  land_region: zText(200).nullable().optional(),
  packliste_default_ansicht: ansichtSchema,
}

const createSchema = z.object({
  ...vacationFields,
  // Alt-Feldnamen (englisch) bleiben erlaubt
  title: zText(200).optional(),
  startDate: zDate.optional(),
  endDate: zDate.optional(),
  destination: zText(300).optional(),
})

const updateSchema = z.object({ id: zId, ...vacationFields })

const deleteQuery = z.object({ id: zId })

export const GET = withAuth(
  async ({ db, userContext, tenant }) => {
    // Ohne verknüpften Mitreisenden keine Urlaube (vorher sah man dann alle in der Liste)
    const sichtbar = sichtbareUrlaube(userContext)
    const vacations = sichtbar
      ? await getVacations(db, tenant.id, 'mitreisenderId' in sichtbar ? sichtbar.mitreisenderId : undefined)
      : []
    return NextResponse.json({ success: true, data: vacations })
  },
  { route: 'GET /api/vacations' }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const titel = body.titel || body.title || ''
    const startdatum = body.startdatum || body.startDate || ''
    const enddatum = body.enddatum || body.endDate || ''
    const reiseziel_name = body.reiseziel_name ?? body.destination ?? ''

    if (!titel || !startdatum || !enddatum) {
      throw new ApiError(400, 'validation', 'Titel, Start- und Enddatum sind erforderlich')
    }

    const vacation = await createVacation(db, tenant.id, {
      titel,
      startdatum,
      abfahrtdatum: body.abfahrtdatum ?? null,
      enddatum,
      reiseziel_name,
      reiseziel_adresse: body.reiseziel_adresse ?? null,
      land_region: body.land_region ?? null,
      packliste_default_ansicht: body.packliste_default_ansicht ?? 'packliste',
    })
    if (!vacation) throw new ApiError(400, 'validation', 'Urlaub konnte nicht angelegt werden')

    await recalculateAllOptimierungFaelligkeiten(db, tenant.id)
    await refreshAllIcalCachesSafe(db, tenant.id, 'ical after vacation create')

    return NextResponse.json({ success: true, data: vacation }, { status: 201 })
  },
  { route: 'POST /api/vacations', schema: createSchema, role: 'admin' }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const { id, ...updates } = body
    const vacation = await updateVacation(db, tenant.id, id, updates)
    if (!vacation) throw new ApiError(404, 'not_found', 'Urlaub nicht gefunden')

    await recalculateAllOptimierungFaelligkeiten(db, tenant.id)

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyIntegrationChange(cfEnv, tenant.id, id)
    await refreshAllIcalCachesSafe(db, tenant.id, 'ical after vacation update')

    return NextResponse.json({ success: true, data: vacation })
  },
  { route: 'PUT /api/vacations', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, env, query, tenant }) => {
    const mailOriginale = await mailOriginaleDesUrlaubs(db, tenant.id, query.id)
    const success = await deleteVacation(db, tenant.id, query.id)
    if (!success) throw new ApiError(404, 'not_found', 'Urlaub nicht gefunden')
    await entferneVerwaisteMailOriginale(db, () => getTeamR2(env, tenant.id), tenant.id, mailOriginale)

    await recalculateAllOptimierungFaelligkeiten(db, tenant.id)
    await refreshAllIcalCachesSafe(db, tenant.id, 'ical after vacation delete')

    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/vacations', query: deleteQuery, role: 'admin' }
)
