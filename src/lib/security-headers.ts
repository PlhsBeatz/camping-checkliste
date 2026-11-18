/**
 * Security-Header für alle Antworten des Workers (siehe worker.ts).
 * Statische Assets bekommen dieselben Basis-Header über public/_headers.
 */

/**
 * Content-Security-Policy – vorerst nur „Report-Only“: Verstöße erscheinen in der
 * Browser-Konsole, blockiert wird nichts. Erst scharf schalten, wenn über einige Zeit
 * keine Meldungen mehr auftauchen.
 *
 * - script-src 'unsafe-inline': Next.js setzt Inline-Skripte (ohne Nonce)
 * - img-src https:: Karten-Kacheln, Google-Places-Fotos, Flaggen, Katalogbilder
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://maps.googleapis.com https://maps.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' wss: https://maps.googleapis.com https://places.googleapis.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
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
  'Content-Security-Policy-Report-Only': CONTENT_SECURITY_POLICY,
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
