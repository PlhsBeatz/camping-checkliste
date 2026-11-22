import { NextRequest, NextResponse } from 'next/server'
import { updateChecklisteKategorie, deleteChecklisteKategorie } from '@/lib/db/checklisten'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { serverError } from '@/lib/api-handler'

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; kategorieId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const { id: checklistId, kategorieId } = await params
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Ungültiger JSON-Body' }, { status: 400 })
    }
    const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
    const titel = typeof o.titel === 'string' ? o.titel.trim() : undefined
    const reihenfolge = typeof o.reihenfolge === 'number' ? o.reihenfolge : undefined
    if (titel === undefined && reihenfolge === undefined) {
      return NextResponse.json({ error: 'titel und/oder reihenfolge erwartet' }, { status: 400 })
    }
    if (titel !== undefined && !titel) {
      return NextResponse.json({ error: 'titel darf nicht leer sein' }, { status: 400 })
    }
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const ok = await updateChecklisteKategorie(db, checklistId, kategorieId, { titel, reihenfolge })
    if (!ok) {
      return NextResponse.json({ error: 'Aktualisierung fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/checklisten/[id]/kategorien/[kategorieId]')
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; kategorieId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr
    const { id: checklistId, kategorieId } = await params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const ok = await deleteChecklisteKategorie(db, checklistId, kategorieId)
    if (!ok) {
      return NextResponse.json({ error: 'Löschen fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/checklisten/[id]/kategorien/[kategorieId]')
  }
}
