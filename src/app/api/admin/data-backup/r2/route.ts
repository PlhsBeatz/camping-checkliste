import { NextResponse } from 'next/server'
import { getTeamR2 } from '@/lib/db/client'
import { isPlausibleR2Key } from '@/lib/data-backup/r2-keys'
import { r2SchluesselDesTeams } from '@/lib/data-backup/team-import'
import { schluesselImTeam } from '@/lib/r2-team'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'
import { requireManageBackups } from '@/lib/api-auth'
import { z } from 'zod'

/**
 * Einzeldatei-Transfer für die Datensicherung mit Bildern (#287).
 *
 * Der Browser baut bzw. entpackt die ZIP selbst; der Worker reicht pro Request nur genau
 * eine R2-Datei durch. So bleiben CPU (10 ms), Speicher (128 MB) und Subrequests im Free-Tier
 * unkritisch – statt alles in einem Request zu laden und zu komprimieren.
 *
 * GET  ?key=…  → Datei aus R2 streamen
 * PUT  ?key=…  → Datei nach R2 schreiben
 * Beides nur für Dateien, auf die Datensätze des aktiven Teams verweisen (#407) – sonst wären
 * fremde Fotos, Buchungs-Mails und die täglichen D1-Sicherungen lesbar bzw. überschreibbar.
 */

/** Obergrenze pro Datei beim Hochladen (Fotos/Mails liegen deutlich darunter) */
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

/** Den Key prüft isPlausibleR2Key; hier nur Typ und Länge */
const keyQuery = z.object({ key: z.string().max(1000).optional() })

function plausibleKey(raw: string | undefined): string | null {
  const key = raw?.trim() ?? ''
  return isPlausibleR2Key(key) ? key : null
}

export const GET = withAuth(
  async ({ db, env, query, tenant }) => {
    const key = plausibleKey(query.key)
    if (!key) return apiErrorResponse(400, 'validation', 'Ungültiger key')
    // Fremde und unbekannte Dateien einheitlich 404
    if (!(await r2SchluesselDesTeams(db, tenant.id, [key])).has(key)) {
      return apiErrorResponse(404, 'not_found', 'Datei fehlt in R2')
    }

    const bucket = await getTeamR2(env, tenant.id)
    if (!bucket) return apiErrorResponse(503, 'unavailable', 'CAMPING_PHOTOS ist nicht gebunden')

    const obj = await bucket.get(key)
    if (!obj) return apiErrorResponse(404, 'not_found', 'Datei fehlt in R2')
    return new NextResponse(obj.body as unknown as ReadableStream, {
      status: 200,
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Content-Length': String(obj.size),
        'Cache-Control': 'no-store',
      },
    })
  },
  { route: 'GET /api/admin/data-backup/r2', permission: requireManageBackups, query: keyQuery }
)

/** Body ist die rohe Datei – daher kein `schema` in withAuth */
export const PUT = withAuth(
  async ({ request, db, env, query, tenant }) => {
    const angefragt = plausibleKey(query.key)
    // ZIP von vor dem Datei-Umzug: gleicher Zielschlüssel wie beim Daten-Import
    const key = angefragt && schluesselImTeam(tenant.id, angefragt)
    if (!key) return apiErrorResponse(400, 'validation', 'Ungültiger key')

    const declared = Number(request.headers.get('content-length') ?? '0')
    if (declared > MAX_UPLOAD_BYTES) {
      return apiErrorResponse(413, 'payload_too_large', 'Datei zu groß')
    }

    const bucket = await getTeamR2(env, tenant.id)
    if (!bucket) return apiErrorResponse(503, 'unavailable', 'CAMPING_PHOTOS ist nicht gebunden')

    /* Nur Dateien annehmen, auf die importierte Daten des Teams verweisen – kein beliebiges Schreiben in den Bucket */
    if (!(await r2SchluesselDesTeams(db, tenant.id, [key])).has(key)) {
      return apiErrorResponse(409, 'conflict', 'Kein Datensatz verweist auf diese Datei – zuerst die Daten importieren.')
    }

    const data = new Uint8Array(await request.arrayBuffer())
    if (data.byteLength === 0) return apiErrorResponse(400, 'validation', 'Leere Datei')
    if (data.byteLength > MAX_UPLOAD_BYTES) {
      return apiErrorResponse(413, 'payload_too_large', 'Datei zu groß')
    }
    const contentType = request.headers.get('content-type')?.trim() || 'application/octet-stream'
    await bucket.put(key, data, { httpMetadata: { contentType } })
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/admin/data-backup/r2', permission: requireManageBackups, query: keyQuery }
)
