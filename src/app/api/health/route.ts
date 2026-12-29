import { NextRequest, NextResponse } from 'next/server'
import { APP_BUILD_ID } from '@/lib/app-version'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { logger } from '@/lib/logger'

/**
 * Leichtgewichtiger Health-Endpoint (öffentlich, siehe `middleware.ts`).
 *
 * - Wird vom `useNetworkStatus`-Hook periodisch aufgerufen, um echte Konnektivität zu prüfen
 *   (`navigator.onLine` lügt bei Captive Portals und schlechter Mobilfunk-Verbindung).
 * - Externer Uptime-Check: `GET /api/health?check=db` prüft zusätzlich D1 mit einem `SELECT 1`
 *   und antwortet bei Fehler mit 503. Ohne Parameter keine DB-Abfrage.
 * - Der Deploy-Workflow erkennt an `build` (Kurz-SHA), ob schon die neue Version antwortet
 *   (`scripts/release/health-check.mjs`).
 *
 * Wichtig: KEIN Service-Worker-Caching für diesen Endpoint, daher `Cache-Control: no-store`.
 * Damit ist sichergestellt, dass eine erfolgreiche Antwort wirklich vom Server stammt und
 * nicht aus dem SW-Cache.
 */
const NO_STORE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  Pragma: 'no-cache',
}

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get('check') === 'db') {
    try {
      const db = await getDB(process.env as unknown as CloudflareEnv)
      await db.prepare('SELECT 1').first()
    } catch (error) {
      logger.error('Health-Check: D1 nicht erreichbar', error, { route: 'GET /api/health' })
      return NextResponse.json({ ok: false, db: false, build: APP_BUILD_ID, ts: Date.now() }, { status: 503, headers: NO_STORE })
    }
    return NextResponse.json({ ok: true, db: true, build: APP_BUILD_ID, ts: Date.now() }, { status: 200, headers: NO_STORE })
  }

  return NextResponse.json({ ok: true, ts: Date.now() }, { status: 200, headers: NO_STORE })
}

export async function HEAD() {
  return new NextResponse(null, { status: 200, headers: NO_STORE })
}
