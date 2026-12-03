import { NextResponse } from 'next/server'
import { legacyNull, withAuth, zIdList, zOptId } from '@/lib/api-handler'
import { setMitreisendeForVacation, getMitreisendeForVacation } from '@/lib/db/mitreisende'
import {
  getVacationTransports,
  setVacationTransports,
  ensureVacationTransportDefaults,
  getTransportVehicles,
  getTransportGruppeIdsForVacation,
} from '@/lib/db/transport'
import { getVacation } from '@/lib/db/vacations'
import { filterVehiclesByGruppeIds } from '@/lib/pauschal-gruppen'
import { defaultTransportIdsForDate, vacationActivityDate } from '@/lib/transport-types'
import { z } from 'zod'
import { zSitzTransportMap } from '@/lib/api-schemas'

const transportsSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  transportIds: zIdList(50).nullish().transform(legacyNull),
  sitzTransportByMitreisender: zSitzTransportMap.nullish().transform(legacyNull),
  ensureDefaults: z.boolean().nullish().transform(legacyNull),
})

const getQuery = z.object({ vacationId: zOptId.optional() })

/**
 * GET /api/vacations/transports?vacationId=
 * Nur lesen – keine Defaults/Prune-Writes (Defaults: Create-Urlaub / PUT mit ensureDefaults).
 *
 * PUT body: { vacationId, transportIds?, sitzTransportByMitreisender?, ensureDefaults? }
 */
export const GET = withAuth(
  async ({ db, query }) => {
    const vacationId = query.vacationId
    if (!vacationId) {
      return NextResponse.json({ success: false, error: 'vacationId erforderlich' }, { status: 400 })
    }
    const vacation = await getVacation(db, vacationId)
    if (!vacation) {
      return NextResponse.json({ success: false, error: 'Urlaub nicht gefunden' }, { status: 404 })
    }

    const [transports, allVehicles, gruppeIds, mitreisende] = await Promise.all([
      getVacationTransports(db, vacationId),
      getTransportVehicles(db),
      getTransportGruppeIdsForVacation(db, vacationId),
      getMitreisendeForVacation(db, vacationId),
    ])

    const eligible = filterVehiclesByGruppeIds(allVehicles, gruppeIds)
    const eligibleIds = new Set(eligible.map((v) => v.id))
    const filteredTransports = transports.filter((t) => eligibleIds.has(t.id))
    const suggestedIds = defaultTransportIdsForDate(
      eligible,
      vacationActivityDate(vacation)
    )

    return NextResponse.json({
      success: true,
      data: {
        transportIds: filteredTransports.map((t) => t.id),
        transports: filteredTransports,
        suggestedIds,
        allVehicles: eligible,
        mitreisendeSitz: Object.fromEntries(
          mitreisende.map((m) => [m.id, m.sitz_transport_id ?? null])
        ),
        needsPrune: filteredTransports.length !== transports.length,
      },
    })
  },
  { route: 'GET /api/vacations/transports', query: getQuery }
)

export const PUT = withAuth(
  async ({ db, body }) => {
    const vacationId = body.vacationId
    if (!vacationId) {
      return NextResponse.json({ success: false, error: 'vacationId erforderlich' }, { status: 400 })
    }
    const vacation = await getVacation(db, vacationId)
    if (!vacation) {
      return NextResponse.json({ success: false, error: 'Urlaub nicht gefunden' }, { status: 404 })
    }

    const [allVehicles, gruppeIds] = await Promise.all([
      getTransportVehicles(db),
      getTransportGruppeIdsForVacation(db, vacationId),
    ])
    const eligible = filterVehiclesByGruppeIds(allVehicles, gruppeIds)
    const allowed = new Set(eligible.map((v) => v.id))

    let filteredIds: string[]
    if (Array.isArray(body.transportIds)) {
      filteredIds = body.transportIds.filter((id) => allowed.has(id))
    } else if (body.ensureDefaults) {
      filteredIds = await ensureVacationTransportDefaults(
        db,
        vacationId,
        vacation.startdatum,
        vacation.abfahrtdatum
      )
      // ensure schreibt nur bei leerer Auswahl; gefilterte IDs zurückgeben
      filteredIds = filteredIds.filter((id) => allowed.has(id))
    } else {
      return NextResponse.json(
        { success: false, error: 'transportIds oder ensureDefaults erforderlich' },
        { status: 400 }
      )
    }

    // Explizit leere Liste + ensureDefaults → Standards setzen
    if (filteredIds.length === 0 && body.ensureDefaults) {
      filteredIds = defaultTransportIdsForDate(
        eligible,
        vacationActivityDate(vacation)
      ).filter((id) => allowed.has(id))
    }

    const ok = await setVacationTransports(db, vacationId, filteredIds)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Speichern fehlgeschlagen' }, { status: 500 })
    }

    if (body.sitzTransportByMitreisender) {
      const mitreisende = await getMitreisendeForVacation(db, vacationId)
      const ids = mitreisende.map((m) => m.id)
      await setMitreisendeForVacation(db, vacationId, ids, body.sitzTransportByMitreisender)
    }

    return NextResponse.json({
      success: true,
      data: { transportIds: filteredIds },
    })
  },
  { route: 'PUT /api/vacations/transports', schema: transportsSchema }
)
