import { NextRequest, NextResponse } from 'next/server'
import { getDB, getCampingPhotosR2, type CloudflareEnv } from '@/lib/db'
import { requireAuth, requireSystemAdmin } from '@/lib/api-auth'
import { R2_KEY_TABLES, isPlausibleR2Key } from '@/lib/data-backup/r2-keys'

/**
 * Einzeldatei-Transfer für die Datensicherung mit Bildern (#287).
 *
 * Der Browser baut bzw. entpackt die ZIP selbst; der Worker reicht pro Request nur genau
 * eine R2-Datei durch. So bleiben CPU (10 ms), Speicher (128 MB) und Subrequests im Free-Tier
 * unkritisch – statt alles in einem Request zu laden und zu komprimieren.
 *
 * GET  ?key=…  → Datei aus R2 streamen
 * PUT  ?key=…  → Datei nach R2 schreiben (nur Keys, die in D1 referenziert sind)
 */

/** Obergrenze pro Datei beim Hochladen (Fotos/Mails liegen deutlich darunter) */
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

function keyFromRequest(request: NextRequest): string | null {
  const key = new URL(request.url).searchParams.get('key')?.trim() ?? ''
  return isPlausibleR2Key(key) ? key : null
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request)
  if (auth instanceof NextResponse) return auth
  const adminErr = requireSystemAdmin(auth.userContext)
  if (adminErr) return adminErr

  const key = keyFromRequest(request)
  if (!key) return NextResponse.json({ error: 'Ungültiger key' }, { status: 400 })

  const bucket = await getCampingPhotosR2(process.env as unknown as CloudflareEnv)
  if (!bucket) return NextResponse.json({ error: 'CAMPING_PHOTOS ist nicht gebunden' }, { status: 503 })

  try {
    const obj = await bucket.get(key)
    if (!obj) return NextResponse.json({ error: 'Datei fehlt in R2' }, { status: 404 })
    return new NextResponse(obj.body as unknown as ReadableStream, {
      status: 200,
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Content-Length': String(obj.size),
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAuth(request)
  if (auth instanceof NextResponse) return auth
  const adminErr = requireSystemAdmin(auth.userContext)
  if (adminErr) return adminErr

  const key = keyFromRequest(request)
  if (!key) return NextResponse.json({ error: 'Ungültiger key' }, { status: 400 })

  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: 'Datei zu groß' }, { status: 413 })
  }

  const env = process.env as unknown as CloudflareEnv
  const bucket = await getCampingPhotosR2(env)
  if (!bucket) return NextResponse.json({ error: 'CAMPING_PHOTOS ist nicht gebunden' }, { status: 503 })

  try {
    /* Nur Dateien annehmen, auf die importierte Daten verweisen – kein beliebiges Schreiben in den Bucket */
    const db = await getDB(env)
    const sql = R2_KEY_TABLES.map((t) => `SELECT 1 AS ok FROM ${t} WHERE r2_object_key = ?1`).join(
      ' UNION ALL '
    )
    const ref = await db.prepare(`${sql} LIMIT 1`).bind(key).first<{ ok: number }>()
    if (!ref) {
      return NextResponse.json(
        { error: 'Kein Datensatz verweist auf diese Datei – zuerst die Daten importieren.' },
        { status: 409 }
      )
    }

    const data = new Uint8Array(await request.arrayBuffer())
    if (data.byteLength === 0) return NextResponse.json({ error: 'Leere Datei' }, { status: 400 })
    if (data.byteLength > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'Datei zu groß' }, { status: 413 })
    }
    const contentType = request.headers.get('content-type')?.trim() || 'application/octet-stream'
    await bucket.put(key, data, { httpMetadata: { contentType } })
    return NextResponse.json({ success: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
