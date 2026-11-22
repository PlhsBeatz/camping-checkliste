import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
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
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError, zIdList, zOptId, zText, zWeight } from '@/lib/api-handler'
import { z } from 'zod'
import { zSitzTransportMap } from '@/lib/api-schemas'

const createSchema = z.object({
  name: zText(100).nullish().transform(legacyNull),
  userId: zOptId.nullish(),
  user_id: zOptId.nullish(),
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
  userId: zOptId.nullish(),
  user_id: zOptId.nullish(),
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


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth
    const { searchParams } = new URL(request.url)
    const vacationId = searchParams.get('vacationId')
    const includeGroups = searchParams.get('includeGroups') === '1'
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    if (vacationId) {
      const mitreisende = await getMitreisendeForVacation(db, vacationId)
      const ids = mitreisende.map((m) => m.id)
      if (!canAccessVacation(userContext, ids)) {
        return NextResponse.json({ error: 'Keine Berechtigung für diesen Urlaub' }, { status: 403 })
      }
      return NextResponse.json({ success: true, data: mitreisende })
    }

    const adminErr = requireAdmin(userContext)
    if (adminErr) return adminErr
    const mitreisende = await getMitreisende(db)
    const gruppen = includeGroups ? await getMitreisendenGruppen(db) : undefined
    return NextResponse.json({ success: true, data: mitreisende, gruppen })
  } catch (error) {
    logger.error('Error in GET /api/mitreisende', error, { route: '/api/mitreisende' })
    return serverError(error, 'GET /api/mitreisende')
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
    const {
      name,
      userId,
      user_id,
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

    const finalUserId = userId ?? user_id
    const finalIsDefault = isDefaultMember ?? is_default_member
    const finalGruppeId = gruppeId ?? gruppe_id

    if (finalGruppeId && !(await mitreisendenGruppeExists(db, finalGruppeId))) {
      return NextResponse.json(
        { success: false, error: 'Der gewählte Haushalt existiert nicht. Bitte Seite aktualisieren.' },
        { status: 400 }
      )
    }

    const id = await createMitreisender(db, name, {
      userId: finalUserId,
      isDefaultMember: finalIsDefault,
      gruppeId: finalGruppeId,
      personentyp: personentyp ?? 'erwachsen',
      farbe,
      koerpergewicht: koerpergewicht ?? null,
    })

    return NextResponse.json({ success: true, data: { id } })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    // Bekannte Zuordnungsfehler als 400 mit verständlicher Meldung, alles andere generisch
    if (errorMessage.includes('existiert nicht')) {
      return NextResponse.json({ success: false, error: errorMessage }, { status: 400 })
    }
    if (errorMessage.includes('FOREIGN KEY')) {
      return NextResponse.json(
        { success: false, error: 'Verknüpfter Datensatz existiert nicht' },
        { status: 400 }
      )
    }
    return serverError(error, 'POST /api/mitreisende')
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
    const {
      id,
      name,
      userId,
      user_id,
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
        db,
        vacationId,
        mitreisendeIds,
        sitzTransportByMitreisender
      )
      if (!success) {
        return NextResponse.json({ success: false, error: 'Failed to set mitreisende for vacation' }, { status: 500 })
      }
      return NextResponse.json({ success: true })
    }

    if (!id || !name) {
      return NextResponse.json({ success: false, error: 'ID and name are required' }, { status: 400 })
    }

    const finalUserId = userId ?? user_id
    const finalIsDefault = isDefaultMember ?? is_default_member
    const finalGruppeId = gruppeId ?? gruppe_id

    if (finalGruppeId && !(await mitreisendenGruppeExists(db, finalGruppeId))) {
      return NextResponse.json(
        { success: false, error: 'Der gewählte Haushalt existiert nicht. Bitte Seite aktualisieren.' },
        { status: 400 }
      )
    }

    await updateMitreisender(db, id, name, {
      userId: finalUserId,
      isDefaultMember: finalIsDefault,
      gruppeId: finalGruppeId,
      personentyp,
      farbe,
      koerpergewicht,
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    // Bekannte Zuordnungsfehler als 400 mit verständlicher Meldung, alles andere generisch
    if (errorMessage.includes('existiert nicht')) {
      return NextResponse.json({ success: false, error: errorMessage }, { status: 400 })
    }
    if (errorMessage.includes('FOREIGN KEY')) {
      return NextResponse.json(
        { success: false, error: 'Verknüpfter Datensatz existiert nicht' },
        { status: 400 }
      )
    }
    return serverError(error, 'PUT /api/mitreisende')
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    if (!id) {
      return NextResponse.json({ success: false, error: 'ID is required' }, { status: 400 })
    }

    const success = await deleteMitreisender(db, id)

    if (!success) {
      return NextResponse.json({ success: false, error: 'Failed to delete mitreisender' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Error in DELETE /api/mitreisende', error, { route: '/api/mitreisende' })
    return serverError(error, 'DELETE /api/mitreisende')
  }
}
