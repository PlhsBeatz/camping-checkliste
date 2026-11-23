import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zId, zText } from '@/lib/api-handler'
import { getVacation } from '@/lib/db/vacations'
import { createShareLink, listShareLinks, revokeShareLink } from '@/lib/db/share-links'

type Params = { id: string }

const createSchema = z.object({ name: zText(100).optional() })
const deleteQuery = z.object({ linkId: zId })

/** GET /api/vacations/[id]/share-links – Nur-Lese-Links der Packliste (#257) */
export const GET = withAuth<Params>(
  async ({ db, params }) => {
    const { id } = params
    const links = await listShareLinks(db, id)
    return NextResponse.json({ success: true, data: links })
  },
  { route: 'GET /api/vacations/[id]/share-links', role: 'admin' }
)

/** POST – neuen Link anlegen; der Klartext-Token wird nur in dieser Antwort geliefert. */
export const POST = withAuth<Params, typeof createSchema>(
  async ({ db, params, body, userContext }) => {
    const { id } = params
    const vacation = await getVacation(db, id)
    if (!vacation) throw new ApiError(404, 'Urlaub nicht gefunden')
    const name = body.name?.trim() || null
    const { link, token } = await createShareLink(db, id, name, userContext.userId)
    return NextResponse.json({ success: true, data: { link, token } }, { status: 201 })
  },
  { route: 'POST /api/vacations/[id]/share-links', schema: createSchema, role: 'admin' }
)

/** DELETE ?linkId= – Link widerrufen */
export const DELETE = withAuth<Params, undefined, typeof deleteQuery>(
  async ({ db, params, query }) => {
    const { id } = params
    const ok = await revokeShareLink(db, id, query.linkId)
    if (!ok) throw new ApiError(404, 'Link nicht gefunden oder bereits widerrufen')
    return NextResponse.json({ success: true, data: { revoked: true } })
  },
  { route: 'DELETE /api/vacations/[id]/share-links', query: deleteQuery, role: 'admin' }
)
