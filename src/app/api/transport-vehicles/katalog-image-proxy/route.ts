import { NextResponse } from 'next/server'
import { withAuth, zText } from '@/lib/api-handler'
import { isSafeExternalUrl } from '@/lib/safe-external-url'
import { z } from 'zod'

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'

const MAX_BYTES = 8_000_000
const MAX_REDIRECTS = 3

const proxyQuery = z.object({ url: zText(2000).optional() })

/**
 * GET /api/transport-vehicles/katalog-image-proxy?url=
 * Vorschau fremder Bild-URLs (Hersteller) – umgeht Hotlink-/CORS-Probleme in der UI.
 * Nur für Admins (Katalog-Bildauswahl) und nur öffentliche Ziele – auch nach Weiterleitungen.
 */
export const GET = withAuth(
  async ({ query }) => {
    const raw = query.url
    if (!raw) {
      return NextResponse.json({ error: 'url erforderlich' }, { status: 400 })
    }
    let target: URL
    try {
      target = new URL(raw)
    } catch {
      return NextResponse.json({ error: 'Ungültige URL' }, { status: 400 })
    }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      return NextResponse.json({ error: 'Nur http(s) erlaubt' }, { status: 400 })
    }

    // Weiterleitungen selbst folgen, damit jedes Ziel geprüft wird
    let res: Response | null = null
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isSafeExternalUrl(target)) {
        return NextResponse.json({ error: 'Ziel nicht erlaubt' }, { status: 400 })
      }
      res = await fetch(target.toString(), {
        redirect: 'manual',
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          'User-Agent': BROWSER_UA,
          Referer: target.origin + '/',
        },
      })
      const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!location) break
      try {
        target = new URL(location, target)
      } catch {
        return NextResponse.json({ error: 'Ungültige Weiterleitung' }, { status: 502 })
      }
      res = null
    }
    if (!res) {
      return NextResponse.json({ error: 'Zu viele Weiterleitungen' }, { status: 502 })
    }
    if (!res.ok) {
      return NextResponse.json(
        { error: `Bild nicht ladbar (HTTP ${res.status})` },
        { status: 502 }
      )
    }
    const mime = (res.headers.get('content-type') || '').split(';')[0]?.trim() || 'image/jpeg'
    if (!mime.startsWith('image/') && !mime.includes('octet-stream')) {
      return NextResponse.json({ error: 'Antwort ist kein Bild' }, { status: 415 })
    }
    // Übergroße Antworten gar nicht erst lesen
    const declared = Number(res.headers.get('content-length') ?? '0')
    if (declared > MAX_BYTES) {
      return NextResponse.json({ error: 'Bildgröße ungültig' }, { status: 400 })
    }
    const buf = await res.arrayBuffer()
    if (buf.byteLength < 200 || buf.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: 'Bildgröße ungültig' }, { status: 400 })
    }
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': mime.startsWith('image/') ? mime : 'image/jpeg',
        'Cache-Control': 'private, max-age=3600',
      },
    })
  },
  { route: 'GET /api/transport-vehicles/katalog-image-proxy', role: 'admin', query: proxyQuery }
)
