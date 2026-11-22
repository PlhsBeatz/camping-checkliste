import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import {
  getMitreisendenGruppen,
  createMitreisendenGruppe,
  updateMitreisendenGruppe,
  deleteMitreisendenGruppe,
  countMitreisendeInGruppe,
} from '@/lib/db/mitreisende'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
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


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const gruppen = await getMitreisendenGruppen(db)
    return NextResponse.json({ success: true, data: gruppen })
  } catch (error) {
    return serverError(error, 'GET /api/mitreisenden-gruppen')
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

    const parsedBody = await parseJsonBody(request, createSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const name = body.name?.trim()
    if (!name) {
      return NextResponse.json({ success: false, error: 'Name ist erforderlich' }, { status: 400 })
    }

    const id = await createMitreisendenGruppe(db, name, {
      urlaubStandardMitnehmen: body.urlaubStandardMitnehmen ?? body.urlaub_standard_mitnehmen ?? false,
      sortOrder: body.sortOrder ?? body.sort_order,
    })
    if (!id) {
      return NextResponse.json({ success: false, error: 'Haushalt konnte nicht erstellt werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: { id } })
  } catch (error) {
    return serverError(error, 'POST /api/mitreisenden-gruppen')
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

    const parsedBody = await parseJsonBody(request, updateSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (!body.id) {
      return NextResponse.json({ success: false, error: 'ID ist erforderlich' }, { status: 400 })
    }

    const urlaubFlag = body.urlaubStandardMitnehmen ?? body.urlaub_standard_mitnehmen
    const sortOrder = body.sortOrder ?? body.sort_order
    const success = await updateMitreisendenGruppe(db, body.id, {
      name: body.name,
      urlaubStandardMitnehmen: urlaubFlag,
      sortOrder,
    })
    if (!success) {
      return NextResponse.json({ success: false, error: 'Haushalt konnte nicht aktualisiert werden' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    return serverError(error, 'PUT /api/mitreisenden-gruppen')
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
    const id = new URL(request.url).searchParams.get('id')
    if (!id) {
      return NextResponse.json({ success: false, error: 'ID ist erforderlich' }, { status: 400 })
    }

    const memberCount = await countMitreisendeInGruppe(db, id)
    if (memberCount > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Der Haushalt enthält noch ${memberCount} Person(en). Bitte zuerst verschieben oder löschen.`,
        },
        { status: 400 }
      )
    }

    const success = await deleteMitreisendenGruppe(db, id)
    if (!success) {
      return NextResponse.json({ success: false, error: 'Haushalt konnte nicht gelöscht werden' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    return serverError(error, 'DELETE /api/mitreisenden-gruppen')
  }
}
