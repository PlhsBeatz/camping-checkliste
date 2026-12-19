import { NextResponse } from 'next/server'
import { getOptimierungen, createOptimierung, reorderOptimierungen } from '@/lib/db/optimierungen'
import { requireWriteOptimierung, requireReadOptimierung } from '@/lib/api-auth'
import { withAuth, zIdList, zOptId } from '@/lib/api-handler'
import { optimierungFields, zOptimierungStatus } from '@/lib/optimierung-schemas'
import { z } from 'zod'

const listQuery = z.object({ status: z.string().max(30).optional() })

const createSchema = z.object({
  ...optimierungFields,
  /** Optional: Client-ID für Offline-Anlegen */
  id: zOptId.nullish(),
})

const reorderSchema = z.object({ orderedIds: zIdList(1000).nullish() })

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    let statusFilter: z.infer<typeof zOptimierungStatus> | undefined
    if (query.status) {
      const parsed = zOptimierungStatus.safeParse(query.status)
      if (!parsed.success) {
        return NextResponse.json({ error: 'Ungültiger status-Filter' }, { status: 400 })
      }
      statusFilter = parsed.data
    }
    // Fälligkeit wird bei Urlaubs-Änderungen und im Daily-Cron neu berechnet – nicht bei jedem Lesen
    const data = await getOptimierungen(db, tenant.id, statusFilter)
    return NextResponse.json({ success: true, data })
  },
  { modul: 'optimierungen', route: 'GET /api/optimierungen', query: listQuery, permission: requireReadOptimierung }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    const titel = body.titel ?? ''
    if (!titel) {
      return NextResponse.json({ error: 'titel ist erforderlich' }, { status: 400 })
    }

    const id = await createOptimierung(db, tenant.id, {
      id: body.id || undefined,
      titel,
      notiz: body.notiz ?? null,
      bereich: body.bereich,
      status: body.status,
      prioritaet: body.prioritaet,
      faelligkeit_modus: body.faelligkeit_modus,
      links: body.links,
    })
    if (!id) {
      return NextResponse.json(
        { error: 'Optimierung konnte nicht angelegt werden' },
        { status: 500 }
      )
    }
    return NextResponse.json({ success: true, id }, { status: 201 })
  },
  { modul: 'optimierungen', route: 'POST /api/optimierungen', schema: createSchema, permission: requireWriteOptimierung }
)

/** Reihenfolge der Optimierungen */
export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const orderedIds = body.orderedIds
    if (!orderedIds || orderedIds.length === 0) {
      return NextResponse.json({ error: 'orderedIds (string[]) erforderlich' }, { status: 400 })
    }
    const ok = await reorderOptimierungen(db, tenant.id, orderedIds)
    if (!ok) {
      return NextResponse.json({ error: 'Sortierung fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  },
  { modul: 'optimierungen', route: 'PUT /api/optimierungen', schema: reorderSchema, permission: requireWriteOptimierung }
)
