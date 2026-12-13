import { NextResponse } from 'next/server'
import {
  getMitreisendenGruppen,
  createMitreisendenGruppe,
  updateMitreisendenGruppe,
  deleteMitreisendenGruppe,
  countMitreisendeInGruppe,
} from '@/lib/db/mitreisende'
import { legacyNull, withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const gruppeFields = {
  name: zText(100).nullish().transform(legacyNull),
  urlaubStandardMitnehmen: z.boolean().nullish().transform(legacyNull),
  urlaub_standard_mitnehmen: z.boolean().nullish().transform(legacyNull),
  sortOrder: z.number().int().nullish().transform(legacyNull),
  sort_order: z.number().int().nullish().transform(legacyNull),
}

const createSchema = z.object(gruppeFields)

const updateSchema = z.object({ ...gruppeFields, id: zOptId.nullish().transform(legacyNull) })

const idQuery = z.object({ id: zOptId.optional() })

export const GET = withAuth(
  async ({ db, tenant }) => {
    const gruppen = await getMitreisendenGruppen(db, tenant.id)
    return NextResponse.json({ success: true, data: gruppen })
  },
  { route: 'GET /api/mitreisenden-gruppen', role: 'admin' }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const name = body.name?.trim()
    if (!name) {
      return NextResponse.json({ success: false, error: 'Name ist erforderlich' }, { status: 400 })
    }

    const id = await createMitreisendenGruppe(db, tenant.id, name, {
      urlaubStandardMitnehmen: body.urlaubStandardMitnehmen ?? body.urlaub_standard_mitnehmen ?? false,
      sortOrder: body.sortOrder ?? body.sort_order,
    })
    if (!id) {
      return NextResponse.json({ success: false, error: 'Haushalt konnte nicht erstellt werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: { id } })
  },
  { route: 'POST /api/mitreisenden-gruppen', schema: createSchema, role: 'admin' }
)

export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    if (!body.id) {
      return NextResponse.json({ success: false, error: 'ID ist erforderlich' }, { status: 400 })
    }

    const urlaubFlag = body.urlaubStandardMitnehmen ?? body.urlaub_standard_mitnehmen
    const sortOrder = body.sortOrder ?? body.sort_order
    const success = await updateMitreisendenGruppe(db, tenant.id, body.id, {
      name: body.name,
      urlaubStandardMitnehmen: urlaubFlag,
      sortOrder,
    })
    if (!success) {
      return NextResponse.json({ success: false, error: 'Haushalt konnte nicht aktualisiert werden' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/mitreisenden-gruppen', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth(
  async ({ db, query, tenant }) => {
    const id = query.id
    if (!id) {
      return NextResponse.json({ success: false, error: 'ID ist erforderlich' }, { status: 400 })
    }

    const memberCount = await countMitreisendeInGruppe(db, tenant.id, id)
    if (memberCount > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Der Haushalt enthält noch ${memberCount} Person(en). Bitte zuerst verschieben oder löschen.`,
        },
        { status: 400 }
      )
    }

    const success = await deleteMitreisendenGruppe(db, tenant.id, id)
    if (!success) {
      return NextResponse.json({ success: false, error: 'Haushalt konnte nicht gelöscht werden' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/mitreisenden-gruppen', query: idQuery, role: 'admin' }
)
