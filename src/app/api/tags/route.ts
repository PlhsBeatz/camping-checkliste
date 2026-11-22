import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getTags, createTag, updateTag, deleteTag } from '@/lib/db/tags'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({
  titel: zText(100).nullish().transform(legacyNull),
  tag_kategorie_id: zOptId.nullish().transform(legacyNull),
  reihenfolge: z.number().int().nullish().transform(legacyNull),
  farbe: zText(50).nullish(),
  icon: zText(100).nullish(),
  beschreibung: zText(2000).nullish(),
})

const updateSchema = z.object({
  id: zOptId.nullish().transform(legacyNull),
  titel: zText(100).nullish().transform(legacyNull),
  tag_kategorie_id: zOptId.nullish().transform(legacyNull),
  reihenfolge: z.number().int().nullish().transform(legacyNull),
  farbe: zText(50).nullish(),
  icon: zText(100).nullish(),
  beschreibung: zText(2000).nullish(),
})


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const tags = await getTags(db)

    return NextResponse.json({ success: true, data: tags })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/tags')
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
    const { titel, tag_kategorie_id: tagKategorieId, reihenfolge, farbe, icon, beschreibung } = body

    if (!titel || !tagKategorieId) {
      return NextResponse.json({ error: 'titel und tag_kategorie_id sind erforderlich' }, { status: 400 })
    }

    const r = reihenfolge ?? 0
    const id = await createTag(db, titel, tagKategorieId, r, farbe, icon, beschreibung)

    if (!id) {
      return NextResponse.json({ error: 'Failed to create tag' }, { status: 400 })
    }

    return NextResponse.json({ success: true, id }, { status: 201 })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/tags')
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
    const { id, titel, tag_kategorie_id: tagKategorieId, reihenfolge, farbe, icon, beschreibung } = body

    if (!id || !titel || !tagKategorieId || reihenfolge === undefined) {
      return NextResponse.json({ error: 'id, titel, tag_kategorie_id und reihenfolge sind erforderlich' }, { status: 400 })
    }

    const success = await updateTag(db, id, titel, tagKategorieId, reihenfolge, farbe, icon, beschreibung)

    if (!success) {
      return NextResponse.json({ error: 'Failed to update tag' }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/tags')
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

    const success = await deleteTag(db, id)

    if (!success) {
      return NextResponse.json({ error: 'Failed to delete tag' }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/tags')
  }
}
