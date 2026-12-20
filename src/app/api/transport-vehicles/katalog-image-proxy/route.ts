import { NextResponse } from 'next/server'
import { withAuth, zText, apiErrorResponse } from '@/lib/api-handler'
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
      return apiErrorResponse(400, 'validation', 'url erforderlich')
    }
    let target: URL
    try {
      target = new URL(raw)
    } catch {
      return apiErrorResponse(400, 'validation', 'Ungültige URL')
    }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      return apiErrorResponse(400, 'validation', 'Nur http(s) erlaubt')
    }

    // Weiterleitungen selbst folgen, damit jedes Ziel geprüft wird
    let res: Response | null = null
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isSafeExternalUrl(target)) {
        return apiErrorResponse(400, 'validation', 'Ziel nicht erlaubt')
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
        return apiErrorResponse(502, 'upstream', 'Ungültige Weiterleitung')
      }
      res = null
    }
    if (!res) {
      return apiErrorResponse(502, 'upstream', 'Zu viele Weiterleitungen')
    }
    if (!res.ok) {
      return apiErrorResponse(502, 'upstream', `Bild nicht ladbar (HTTP ${res.status})`)
    }
    const mime = (res.headers.get('content-type') || '').split(';')[0]?.trim() || 'image/jpeg'
    if (!mime.startsWith('image/') && !mime.includes('octet-stream')) {
      return apiErrorResponse(415, 'unsupported_media_type', 'Antwort ist kein Bild')
    }
    // Übergroße Antworten gar nicht erst lesen
    const declared = Number(res.headers.get('content-length') ?? '0')
    if (declared > MAX_BYTES) {
      return apiErrorResponse(400, 'validation', 'Bildgröße ungültig')
    }
    const buf = await res.arrayBuffer()
    if (buf.byteLength < 200 || buf.byteLength > MAX_BYTES) {
      return apiErrorResponse(400, 'validation', 'Bildgröße ungültig')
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
