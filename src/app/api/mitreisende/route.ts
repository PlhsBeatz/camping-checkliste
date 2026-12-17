import { NextResponse } from 'next/server'
import {
  getMitreisende,
  getMitreisendeForVacation,
  createMitreisender,
  updateMitreisender,
  deleteMitreisender,
  setMitreisendeForVacation,
  getMitreisendenGruppen,
  mitreisendenGruppeExists,
} from '@/lib/db/mitreisende'
import { requireFaehigkeit } from '@/lib/api-auth'
import { isMitreisenderVerknuepft } from '@/lib/db/mitgliedschaften'
import { canManageMembers } from '@/lib/faehigkeiten'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { ApiError, legacyNull, withAuth, zIdList, zOptId, zText, zWeight } from '@/lib/api-handler'
import { z } from 'zod'
import { zSitzTransportMap } from '@/lib/api-schemas'

const createSchema = z.object({
  name: zText(100).nullish().transform(legacyNull),
  isDefaultMember: z.boolean().nullish().transform(legacyNull),
  is_default_member: z.boolean().nullish().transform(legacyNull),
  gruppeId: zOptId.nullish(),
  gruppe_id: zOptId.nullish(),
  personentyp: z.enum(['erwachsen', 'kind']).nullish().transform(legacyNull),
  farbe: zText(50).nullish(),
  koerpergewicht: zWeight.nullish(),
})

const updateSchema = z.object({
  id: zOptId.nullish().transform(legacyNull),
  name: zText(100).nullish().transform(legacyNull),
  isDefaultMember: z.boolean().nullish().transform(legacyNull),
  is_default_member: z.boolean().nullish().transform(legacyNull),
  gruppeId: zOptId.nullish(),
  gruppe_id: zOptId.nullish(),
  personentyp: z.enum(['erwachsen', 'kind']).nullish().transform(legacyNull),
  farbe: zText(50).nullish(),
  koerpergewicht: zWeight.nullish(),
  vacationId: zOptId.nullish().transform(legacyNull),
  mitreisendeIds: zIdList(200).nullish().transform(legacyNull),
  sitzTransportByMitreisender: zSitzTransportMap.nullish().transform(legacyNull),
})

const getQuery = z.object({
  vacationId: zOptId.optional(),
  includeGroups: z.string().max(10).optional(),
})
const deleteQuery = z.object({ id: zOptId.optional() })

/** Bekannte Zuordnungsfehler der DB-Schicht als 400 mit verständlicher Meldung, alles andere unverändert */
function zuordnungsfehler(error: unknown): unknown {
  const errorMessage = error instanceof Error ? error.message : String(error)
  if (errorMessage.includes('existiert nicht') || errorMessage.includes('Haushalt anlegen')) {
    return new ApiError(400, 'validation', errorMessage)
  }
  if (errorMessage.includes('FOREIGN KEY')) return new ApiError(400, 'validation', 'Verknüpfter Datensatz existiert nicht')
  return error
}

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const vacationId = query.vacationId
    const includeGroups = query.includeGroups === '1'

    if (vacationId) {
      const [, mitreisende] = await Promise.all([
        requireUrlaubZugriff(db, userContext, vacationId),
        getMitreisendeForVacation(db, tenant.id, vacationId),
      ])
      return NextResponse.json({ success: true, data: mitreisende })
    }

    const adminErr = requireFaehigkeit(canManageMembers)(userContext)
    if (adminErr) return adminErr
    const mitreisende = await getMitreisende(db, tenant.id)
    const gruppen = includeGroups ? await getMitreisendenGruppen(db, tenant.id) : undefined
    return NextResponse.json({ success: true, data: mitreisende, gruppen })
  },
  { route: 'GET /api/mitreisende', query: getQuery }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    try {
      const {
        name,
        isDefaultMember,
        is_default_member,
        gruppeId,
        gruppe_id,
        personentyp,
        farbe,
        koerpergewicht,
      } = body

      if (!name) {
        return NextResponse.json({ success: false, error: 'Name is required' }, { status: 400 })
      }

      const finalIsDefault = isDefaultMember ?? is_default_member
      const finalGruppeId = gruppeId ?? gruppe_id

      if (finalGruppeId && !(await mitreisendenGruppeExists(db, tenant.id, finalGruppeId))) {
        return NextResponse.json(
          { success: false, error: 'Der gewählte Haushalt existiert nicht. Bitte Seite aktualisieren.' },
          { status: 400 }
        )
      }

      const id = await createMitreisender(db, tenant.id, name, {
        isDefaultMember: finalIsDefault,
        gruppeId: finalGruppeId,
        personentyp: personentyp ?? 'erwachsen',
        farbe,
        koerpergewicht: koerpergewicht ?? null,
      })

      return NextResponse.json({ success: true, data: { id } })
    } catch (error) {
      throw zuordnungsfehler(error)
    }
  },
  { route: 'POST /api/mitreisende', schema: createSchema, role: 'admin' }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    try {
      const {
        id,
        name,
        isDefaultMember,
        is_default_member,
        gruppeId,
        gruppe_id,
        personentyp,
        farbe,
        koerpergewicht,
        vacationId,
        mitreisendeIds,
        sitzTransportByMitreisender,
      } = body

      if (vacationId && mitreisendeIds) {
        const success = await setMitreisendeForVacation(
          db, tenant.id,
          vacationId,
          mitreisendeIds,
          sitzTransportByMitreisender
        )
        if (success === null) throw new ApiError(404, 'not_found', 'Urlaub nicht gefunden')
        if (!success) {
          return NextResponse.json({ success: false, error: 'Failed to set mitreisende for vacation' }, { status: 500 })
        }
        return NextResponse.json({ success: true })
      }

      if (!id || !name) {
        return NextResponse.json({ success: false, error: 'ID and name are required' }, { status: 400 })
      }

      const finalIsDefault = isDefaultMember ?? is_default_member
      const finalGruppeId = gruppeId ?? gruppe_id

      if (finalGruppeId && !(await mitreisendenGruppeExists(db, tenant.id, finalGruppeId))) {
        return NextResponse.json(
          { success: false, error: 'Der gewählte Haushalt existiert nicht. Bitte Seite aktualisieren.' },
          { status: 400 }
        )
      }

      const aktualisiert = await updateMitreisender(db, tenant.id, id, name, {
        isDefaultMember: finalIsDefault,
        gruppeId: finalGruppeId,
        personentyp,
        farbe,
        koerpergewicht,
      })
      if (!aktualisiert) throw new ApiError(404, 'not_found', 'Mitreisender nicht gefunden')

      return NextResponse.json({ success: true })
    } catch (error) {
      throw zuordnungsfehler(error)
    }
  },
  { route: 'PUT /api/mitreisende', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const id = query.id

    if (!id) {
      return NextResponse.json({ success: false, error: 'ID is required' }, { status: 400 })
    }

    // Verknüpftes Konto: erst den Zugang zum Team entziehen (DELETE /api/users/[id]), dann löschen (#405)
    if (await isMitreisenderVerknuepft(db, tenant.id, id)) {
      throw new ApiError(409, 'conflict', 'Mit diesem Mitreisenden ist ein Benutzerkonto verknüpft – erst den Zugang entziehen')
    }
    const success = await deleteMitreisender(db, tenant.id, id)

    if (!success) throw new ApiError(404, 'not_found', 'Mitreisender nicht gefunden')

    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/mitreisende', query: deleteQuery, role: 'admin' }
)
