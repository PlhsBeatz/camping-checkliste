import { NextResponse } from 'next/server'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { loescheTeamGrundrisse } from '@/lib/grundriss-team'
import { ApiError, withAuth, zJsonObject, zOptId, apiErrorResponse } from '@/lib/api-handler'
import { hasAnyMitreisendenGruppe, mitreisendenGruppeExists } from '@/lib/db/mitreisende'
import {
  getTransportVehiclesWithFestgewicht,
  createTransportVehicle,
  updateTransportVehicle,
  deleteTransportVehicle,
  replaceTransportVehicle,
  isTransportVehicleInUse,
  inactivateTransportVehicle,
  transportNameVergeben,
  transportVerweiseImTeam,
} from '@/lib/db/transport'
import type { TransportVehicleInput } from '@/lib/db/types'
import { z } from 'zod'
import { isAnbau, isFahrzeugtyp, zulGesamtgewichtForAnbau } from '@/lib/transport-types'

const transportBodySchema = zJsonObject // Felder prüft parseTransportBody einzeln
const NAME_VERGEBEN = 'Ein Transportmittel mit diesem Namen gibt es schon'
const getQuery = z.object({ usageId: zOptId.optional() })
const idQuery = z.object({ id: zOptId.optional() })


function parseTransportBody(body: Record<string, unknown>): TransportVehicleInput | { error: string } {
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return { error: 'Name ist erforderlich' }

  const fahrzeugtyp =
    typeof body.fahrzeugtyp === 'string' && isFahrzeugtyp(body.fahrzeugtyp)
      ? body.fahrzeugtyp
      : undefined

  const eigengewicht = Number(body.eigengewicht)
  if (!Number.isFinite(eigengewicht) || eigengewicht < 0) {
    return { error: 'Eigengewicht muss 0 oder größer sein' }
  }

  let zulGesamtgewicht = Number(body.zulGesamtgewicht ?? body.zul_gesamtgewicht)
  const maxTraglast =
    body.maxTraglast != null || body.max_traglast != null
      ? Number(body.maxTraglast ?? body.max_traglast)
      : null

  if (fahrzeugtyp && isAnbau(fahrzeugtyp)) {
    if (maxTraglast == null || !Number.isFinite(maxTraglast) || maxTraglast <= 0) {
      return { error: 'Max. Traglast muss größer als 0 sein' }
    }
    zulGesamtgewicht = zulGesamtgewichtForAnbau(eigengewicht, maxTraglast)
  } else if (!Number.isFinite(zulGesamtgewicht) || zulGesamtgewicht <= 0) {
    return { error: 'Zulässiges Gesamtgewicht muss größer als 0 sein' }
  }

  const maxStuetzlastRaw = body.maxStuetzlast ?? body.max_stuetzlast
  const maxStuetzlast =
    maxStuetzlastRaw != null && maxStuetzlastRaw !== ''
      ? Number(maxStuetzlastRaw)
      : null

  const gruppeRaw = body.gruppeId ?? body.gruppe_id
  const gruppeId =
    typeof gruppeRaw === 'string' && gruppeRaw.trim()
      ? gruppeRaw.trim()
      : gruppeRaw === null
        ? null
        : undefined

  return {
    name,
    icon: typeof body.icon === 'string' ? body.icon : body.icon === null ? null : undefined,
    zulGesamtgewicht,
    eigengewicht,
    festInstalliertMitrechnen: !!(body.festInstalliertMitrechnen ?? body.fest_installiert_mitrechnen),
    fahrzeugtyp: fahrzeugtyp ?? null,
    hersteller: typeof body.hersteller === 'string' ? body.hersteller : null,
    modell: typeof body.modell === 'string' ? body.modell : null,
    baujahr:
      body.baujahr != null && body.baujahr !== ''
        ? Number(body.baujahr)
        : null,
    laengeM:
      body.laengeM != null || body.laenge_m != null
        ? Number(body.laengeM ?? body.laenge_m)
        : null,
    breiteM:
      body.breiteM != null || body.breite_m != null
        ? Number(body.breiteM ?? body.breite_m)
        : null,
    grundrissJson:
      typeof body.grundrissJson === 'string'
        ? body.grundrissJson
        : typeof body.grundriss_json === 'string'
          ? body.grundriss_json
          : null,
    maxStuetzlast:
      maxStuetzlast != null && Number.isFinite(maxStuetzlast) && maxStuetzlast > 0
        ? maxStuetzlast
        : null,
    maxTraglast:
      maxTraglast != null && Number.isFinite(maxTraglast) && maxTraglast > 0 ? maxTraglast : null,
    aktivVon:
      typeof body.aktivVon === 'string'
        ? body.aktivVon
        : typeof body.aktiv_von === 'string'
          ? body.aktiv_von
          : null,
    aktivBis:
      typeof body.aktivBis === 'string'
        ? body.aktivBis
        : typeof body.aktiv_bis === 'string'
          ? body.aktiv_bis
          : null,
    traegerTransportId:
      typeof body.traegerTransportId === 'string'
        ? body.traegerTransportId
        : typeof body.traeger_transport_id === 'string'
          ? body.traeger_transport_id
          : null,
    gruppeId,
    urlaubStandard: !!(body.urlaubStandard ?? body.urlaub_standard),
  }
}

/**
 * Haushalt prüfen; Default wird einmalig in create/updateTransportVehicle gesetzt.
 * Ohne Angabe muss es mindestens einen Haushalt geben – sonst schlägt der Default
 * (Fremdschlüssel auf `mitreisenden_gruppe`) mit einem 500er fehl.
 */
async function validateGruppeIdForWrite(
  db: D1Database,
  mandantId: string,
  parsed: TransportVehicleInput
): Promise<{ error: string } | null> {
  if (!parsed.gruppeId) {
    if (await hasAnyMitreisendenGruppe(db, mandantId)) return null
    return { error: 'Bitte zuerst unter Mitreisende einen Haushalt anlegen.' }
  }
  if (!(await mitreisendenGruppeExists(db, mandantId, parsed.gruppeId))) {
    return { error: 'Haushalt nicht gefunden' }
  }
  return null
}

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const usageId = query.usageId
    if (usageId) {
      const inUse = await isTransportVehicleInUse(db, tenant.id, usageId)
      return NextResponse.json({ success: true, data: { inUse } })
    }

    const vehicles = await getTransportVehiclesWithFestgewicht(db, tenant.id)

    return NextResponse.json({
      success: true,
      data: vehicles,
    })
  },
  { route: 'GET /api/transport-vehicles', query: getQuery }
)

/**
 * POST /api/transport-vehicles
 * Erstellen oder Ersetzen (body.replaceOfId + tauschdatum)
 */
export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const parsed = parseTransportBody(body)
    if ('error' in parsed) {
      return apiErrorResponse(400, 'validation', parsed.error)
    }

    const gruppeErr = await validateGruppeIdForWrite(db, tenant.id, parsed)
    if (gruppeErr) {
      return apiErrorResponse(400, 'validation', gruppeErr.error)
    }
    // Träger/Nachfolger dürfen nur Fahrzeuge des Teams sein
    if (!(await transportVerweiseImTeam(db, tenant.id, [parsed.traegerTransportId, parsed.ersetztDurchId]))) {
      throw new ApiError(404, 'not_found', 'Transportmittel nicht gefunden')
    }

    const replaceOfId =
      typeof body.replaceOfId === 'string'
        ? body.replaceOfId
        : typeof body.replace_of_id === 'string'
          ? body.replace_of_id
          : null
    const tauschdatum =
      typeof body.tauschdatum === 'string'
        ? body.tauschdatum
        : typeof body.swapDate === 'string'
          ? body.swapDate
          : null

    if (replaceOfId) {
      if (!tauschdatum?.trim()) {
        return apiErrorResponse(400, 'validation', 'Tauschdatum ist erforderlich')
      }
      const result = await replaceTransportVehicle(db, tenant.id, replaceOfId, tauschdatum.trim(), parsed)
      if (!result) {
        return apiErrorResponse(500, 'internal', 'Fehler beim Ersetzen')
      }
      return NextResponse.json({ success: true, data: { id: result.newId, replaced: replaceOfId } })
    }

    if (await transportNameVergeben(db, tenant.id, parsed.name)) throw new ApiError(409, 'conflict', NAME_VERGEBEN)
    const id = await createTransportVehicle(db, tenant.id, parsed)
    if (!id) {
      return apiErrorResponse(500, 'internal', 'Fehler beim Erstellen')
    }

    return NextResponse.json({ success: true, data: { id } })
  },
  { route: 'POST /api/transport-vehicles', schema: transportBodySchema, role: 'admin' }
)

/**
 * PUT /api/transport-vehicles
 */
export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const id = typeof body.id === 'string' ? body.id : null
    if (!id) {
      return apiErrorResponse(400, 'validation', 'ID ist erforderlich')
    }

    if (body.action === 'inactivate') {
      const ok = await inactivateTransportVehicle(db, tenant.id, id)
      if (!ok) throw new ApiError(404, 'not_found', 'Transportmittel nicht gefunden')
      return NextResponse.json({ success: true, data: { inactivated: true } })
    }

    const parsed = parseTransportBody(body)
    if ('error' in parsed) {
      return apiErrorResponse(400, 'validation', parsed.error)
    }

    const gruppeErr = await validateGruppeIdForWrite(db, tenant.id, parsed)
    if (gruppeErr) {
      return apiErrorResponse(400, 'validation', gruppeErr.error)
    }
    // Träger/Nachfolger dürfen nur Fahrzeuge des Teams sein
    if (!(await transportVerweiseImTeam(db, tenant.id, [parsed.traegerTransportId, parsed.ersetztDurchId]))) {
      throw new ApiError(404, 'not_found', 'Transportmittel nicht gefunden')
    }

    if (await transportNameVergeben(db, tenant.id, parsed.name, id)) throw new ApiError(409, 'conflict', NAME_VERGEBEN)
    const success = await updateTransportVehicle(db, tenant.id, id, parsed)
    if (!success) throw new ApiError(404, 'not_found', 'Transportmittel nicht gefunden')

    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/transport-vehicles', schema: transportBodySchema, role: 'admin' }
)

/**
 * DELETE /api/transport-vehicles
 */
export const DELETE = withAuth(
  async ({ db, env, query, tenant }) => {
    const id = query.id

    if (!id) {
      return apiErrorResponse(400, 'validation', 'ID ist erforderlich')
    }

    const success = await deleteTransportVehicle(db, tenant.id, id)
    if (!success) throw new ApiError(404, 'not_found', 'Transportmittel nicht gefunden')
    // Grundriss-Kopien des Fahrzeugs im Team mitnehmen (Katalog-Bilder bleiben)
    const bucket = await getCampingPhotosR2(env)
    if (bucket) await loescheTeamGrundrisse(bucket, tenant.id, id)

    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/transport-vehicles', query: idQuery, role: 'admin' }
)
