import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import {
  getTagKategorien,
  updateTagKategorie,
  createTagKategorie,
  deleteTagKategorie,
} from '@/lib/db/tags'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({ titel: zText(100).nullish().transform(legacyNull), reihenfolge: z.number().int().nullish().transform(legacyNull) })

const updateSchema = z.object({ id: zOptId.nullish().transform(legacyNull), titel: zText(100).nullish().transform(legacyNull), reihenfolge: z.number().int().nullish().transform(legacyNull) })


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const data = await getTagKategorien(db)
    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/tag-kategorien')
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
    const { titel, reihenfolge } = body

    if (!titel?.trim()) {
      return NextResponse.json({ error: 'titel ist erforderlich' }, { status: 400 })
    }

    const r = reihenfolge ?? 0
    const id = await createTagKategorie(db, titel.trim(), r)
    if (!id) {
      return NextResponse.json({ error: 'Erstellen fehlgeschlagen' }, { status: 400 })
    }
    return NextResponse.json({ success: true, id }, { status: 201 })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/tag-kategorien')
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
    const { id, titel, reihenfolge } = body

    if (!id || titel === undefined || titel === '' || reihenfolge === undefined) {
      return NextResponse.json({ error: 'id, titel und reihenfolge sind erforderlich' }, { status: 400 })
    }

    const success = await updateTagKategorie(db, id, titel, reihenfolge)
    if (!success) {
      return NextResponse.json({ error: 'Aktualisierung fehlgeschlagen' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/tag-kategorien')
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
      return NextResponse.json({ error: 'id ist erforderlich' }, { status: 400 })
    }
    const success = await deleteTagKategorie(db, id)
    if (!success) {
      return NextResponse.json({ error: 'Löschen fehlgeschlagen' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/tag-kategorien')
  }
}
