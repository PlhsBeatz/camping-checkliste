/**
 * Security-Header für alle Antworten des Workers (siehe worker.ts).
 * Statische Assets bekommen dieselben Basis-Header über public/_headers.
 */

/** Endpunkt für CSP-Verstoßberichte (wird in worker.ts vor Next.js beantwortet). */
export const CSP_REPORT_PATH = '/csp-report'

/**
 * Content-Security-Policy (blockierend seit 1.2.2, vorher Report-Only seit 1.2.0).
 * Verstöße meldet der Browser zusätzlich an {@link CSP_REPORT_PATH} → Workers-Logs.
 *
 * - script-src 'unsafe-inline': Next.js setzt Inline-Skripte (ohne Nonce)
 * - Google Maps JS API: Skripte/Daten von *.googleapis.com und *.gstatic.com
 * - img-src https:: Karten-Kacheln (Leaflet), Google-Places-Fotos, Flaggen, Katalogbilder
 * - connect-src: Sonnen-Ausrichtung lädt Satellitenkacheln (Esri) und Overpass-Daten
 *   direkt im Browser (fetch), siehe satellite-tile-cache.ts / pitch-orientation-osm.ts
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://*.googleapis.com https://*.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  [
    "connect-src 'self' wss:",
    'https://*.googleapis.com https://*.gstatic.com',
    'https://services.arcgisonline.com',
    'https://overpass-api.de https://overpass.kumi.systems',
  ].join(' '),
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  `report-uri ${CSP_REPORT_PATH}`,
].join('; ')

/**
 * Nur genutzte Browser-Funktionen erlauben: Standort (Reise-Modus, Rastplätze),
 * Lage-/Kompass-Sensoren (Sonnen-Ausrichtung), Kamera (Foto-Upload), Zwischenablage.
 */
export const PERMISSIONS_POLICY = [
  'geolocation=(self)',
  'camera=(self)',
  'accelerometer=(self)',
  'gyroscope=(self)',
  'magnetometer=(self)',
  'clipboard-write=(self)',
  'microphone=()',
  'payment=()',
  'usb=()',
  'browsing-topics=()',
].join(', ')

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': PERMISSIONS_POLICY,
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
}

/**
 * Header an eine Antwort hängen. WebSocket-Upgrades (101) bleiben unverändert –
 * ihre Antwort darf nicht neu verpackt werden.
 */
export function withSecurityHeaders(response: Response): Response {
  if (response.status === 101 || (response as Response & { webSocket?: unknown }).webSocket) {
    return response
  }
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const MAX_REPORT_BYTES = 8 * 1024

/**
 * Nimmt CSP-Verstoßberichte an und schreibt eine kompakte Zeile ins Log.
 * Kein D1-Zugriff, keine Auth (Browser senden Berichte ohne Cookies); Body begrenzt.
 */
export async function handleCspReport(request: Request): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  try {
    const text = (await request.text()).slice(0, MAX_REPORT_BYTES)
    const parsed: unknown = JSON.parse(text)
    // report-uri: { "csp-report": {...} } · Reporting API: [{ type, body: {...} }]
    const reports = Array.isArray(parsed) ? parsed.map((r) => r?.body) : [(parsed as Record<string, unknown>)?.['csp-report']]
    for (const r of reports.slice(0, 10)) {
      if (!r || typeof r !== 'object') continue
      const rep = r as Record<string, unknown>
      const pick = (...keys: string[]) => keys.map((k) => rep[k]).find((v) => typeof v === 'string') as string | undefined
      let page = pick('document-uri', 'documentURL') ?? ''
      try {
        page = new URL(page).pathname
      } catch {
        // kein gültiger URL – unverändert lassen
      }
      console.warn(
        'CSP-Verstoß',
        JSON.stringify({
          directive: pick('effective-directive', 'effectiveDirective', 'violated-directive'),
          blocked: pick('blocked-uri', 'blockedURL'),
          page,
        })
      )
    }
  } catch {
    // ungültiger Bericht – ignorieren
  }
  return new Response(null, { status: 204 })
}
