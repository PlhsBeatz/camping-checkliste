/**
 * Custom Worker: Bindet PackingSyncDO (Durable Object) ein und leitet
 * WebSocket-Anfragen an /api/packing-sync/ws an die DO weiter.
 * Alle anderen Anfragen gehen an die Next.js-App (OpenNext).
 */

// `.open-next/worker.js` entsteht erst durch `opennextjs-cloudflare build` – NACH der
// Typprüfung von `next build`. Deshalb Import ohne Typauflösung und fester Typ unten.
// (`@ts-ignore` statt `@ts-expect-error`: lokal existiert die Datei oft schon.)
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- Build-Artefakt, existiert bei der Typprüfung ggf. noch nicht
import openNextWorker from './.open-next/worker.js'
import { PackingSyncDO } from './src/durable-objects/PackingSyncDO'
import { ingestBookingEmail } from './src/lib/booking-email-ingest'
import { authorizePackingSyncSocket, PACKING_SYNC_TEILNEHMER_HEADER } from './src/lib/packing-sync-auth'
import { packingSyncDoName } from './src/lib/packing-sync'
import { istPlattformLauf, offeneTeamsFuerTageslauf } from './src/lib/tageslauf'
import { logger } from './src/lib/logger'
import { runScheduledD1Backup } from './src/lib/data-backup/scheduled-r2-backup'
import { CSP_REPORT_PATH, handleCspReport, withSecurityHeaders } from './src/lib/security-headers'

export { PackingSyncDO }

const PACKING_SYNC_WS_PATH = '/api/packing-sync/ws'
const PITCH_ORIENTATION_PATH = '/api/pitch-orientation'
const MAP_TILES_PREFIX = '/api/map-tiles/'

/** Früher Edge-Cache für Sonnenausrichtung – spart OpenNext-CPU (Error 1102). */
function pitchOrientationCacheKey(url: URL): Request | null {
  const lat = Number(url.searchParams.get('lat'))
  const lng = Number(url.searchParams.get('lng'))
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  const rLat = lat.toFixed(4)
  const rLng = lng.toFixed(4)
  return new Request(
    `https://camping-checkliste.pitch-cache/${rLat}/${rLng}`,
    { method: 'GET' }
  )
}

function mapTileCacheKey(url: URL): Request | null {
  // /api/map-tiles/:source/:z/:x/:y
  const parts = url.pathname.split('/')
  // ['', 'api', 'map-tiles', source, z, x, y]
  if (parts.length < 7) return null
  const source = parts[3]
  const z = parts[4]
  const x = parts[5]
  const y = parts[6]
  if (source !== 'satellite' && source !== 'osm') return null
  if (!z || !x || !y) return null
  return new Request(
    `https://camping-checkliste.tile-cache/${source}/${z}/${x}/${y}`,
    { method: 'GET' }
  )
}

interface WorkerEnv {
  PACKING_SYNC_DO: DurableObjectNamespace
  DB?: D1Database
  CAMPING_PHOTOS?: R2Bucket
  ASSETS?: Fetcher
  INTEGRATION_CRON_SECRET?: string
  JWT_SECRET?: string
}

/** OpenNext-Handler (Next.js-App) – Typ unabhängig vom Build-Artefakt. */
const handler = openNextWorker as {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response>
}

const CRON_DAILY_PATH = '/api/integrations/cron/daily'
/** Muss exakt einem Eintrag in `triggers.crons` (wrangler.jsonc) entsprechen. */
const BACKUP_CRON = '30 2 * * *'

/** Tägliches D1-Backup nach R2 (#252) – direkt im Worker, ohne OpenNext. */
async function runBackupCron(env: WorkerEnv): Promise<void> {
  const log = logger.child({ handler: 'scheduled', job: 'd1-backup' })
  if (!env.DB || !env.CAMPING_PHOTOS) {
    log.error('Backup übersprungen: DB- oder R2-Binding fehlt')
    return
  }
  try {
    const result = await runScheduledD1Backup(env.DB, env.CAMPING_PHOTOS)
    log.info('D1-Backup gespeichert', {
      key: result.key,
      jsonChars: result.jsonChars,
      tables: result.tables,
      rows: result.rows,
      deleted: result.deleted.length,
      durationMs: result.durationMs,
    })
    if (result.warnings.length) log.warn('D1-Backup mit Warnungen', undefined, { warnings: result.warnings })
  } catch (err) {
    log.error('D1-Backup fehlgeschlagen', err)
  }
}

async function routeRequest(
  request: Request,
  env: WorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const url = new URL(request.url)

  // WebSocket-Upgrade für Packlisten-Sync: an DO weiterleiten
  if (url.pathname === PACKING_SYNC_WS_PATH) {
    const vacationId = url.searchParams.get('vacationId')
    if (!vacationId) {
      return new Response('vacationId required', { status: 400 })
    }
    // Läuft vor der Next-Middleware → Anmeldung und Urlaubszugriff hier prüfen
    const access = await authorizePackingSyncSocket(request, env.DB, env.JWT_SECRET, vacationId)
    if (!access.ok) {
      return new Response(access.message, { status: access.status })
    }
    const stub = env.PACKING_SYNC_DO.get(
      env.PACKING_SYNC_DO.idFromName(packingSyncDoName(access.teilnehmer.mandantId, vacationId))
    )
    // Teilnehmer für spätere Prüfungen im DO mitgeben (#405); immer überschreiben, damit ein Client
    // den internen Header nicht selbst setzen kann
    const headers = new Headers(request.headers)
    headers.set(PACKING_SYNC_TEILNEHMER_HEADER, JSON.stringify(access.teilnehmer))
    return stub.fetch(new Request(request, { headers }))
  }

  // Cloudflare-spezifisch: caches.default (nicht im Standard CacheStorage-Typ)
  const cache = (caches as unknown as { default: Cache }).default

  // Sonnenausrichtung: Cache-HIT vor OpenNext (sonst oft Error 1102 durch Framework-CPU)
  if (request.method === 'GET' && url.pathname === PITCH_ORIENTATION_PATH) {
    const pitchKey = pitchOrientationCacheKey(url)
    if (pitchKey) {
      const cached = await cache.match(pitchKey)
      if (cached) {
        const headers = new Headers(cached.headers)
        headers.set('X-Pitch-Cache', 'HIT')
        return new Response(cached.body, { status: cached.status, headers })
      }
    }
  }

  // Kachel-Proxy: Cache-HIT vor OpenNext
  if (request.method === 'GET' && url.pathname.startsWith(MAP_TILES_PREFIX)) {
    const tileKey = mapTileCacheKey(url)
    if (tileKey) {
      const cached = await cache.match(tileKey)
      if (cached) {
        const headers = new Headers(cached.headers)
        headers.set('X-Tile-Cache', 'HIT')
        return new Response(cached.body, { status: cached.status, headers })
      }
    }
  }

  return handler.fetch(request, env, ctx)
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    // CSP-Berichte direkt beantworten – ohne Next.js, Middleware oder D1
    if (new URL(request.url).pathname === CSP_REPORT_PATH) {
      return handleCspReport(request)
    }
    return withSecurityHeaders(await routeRequest(request, env, ctx))
  },

  async email(
    message: ForwardableEmailMessage,
    env: WorkerEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    const db = env.DB
    if (!db) {
      logger.error('DB-Binding fehlt – Buchungsmail nicht verarbeitet', undefined, { handler: 'email' })
      return
    }
    ctx.waitUntil(
      ingestBookingEmail(message, { DB: db, CAMPING_PHOTOS: env.CAMPING_PHOTOS }).catch((err) => {
        logger.error('Buchungsmail-Import fehlgeschlagen', err, { handler: 'email' })
      })
    )
  },

  async scheduled(
    controller: ScheduledController,
    env: WorkerEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    // Eigener Cron-Lauf fürs Backup – nicht im ohnehin CPU-lastigen Tageslauf (Error 1102)
    if (controller.cron === BACKUP_CRON) {
      ctx.waitUntil(runBackupCron(env))
      return
    }
    const secret = env.INTEGRATION_CRON_SECRET?.trim()
    if (!secret) {
      logger.warn('INTEGRATION_CRON_SECRET fehlt – Cron übersprungen', undefined, { handler: 'scheduled' })
      return
    }
    // Stündlicher Tageslauf je Team (#408): die Next-Route nur starten, wenn ein Team dran ist oder
    // der tägliche Plattform-Lauf ansteht – spart den Kaltstart von OpenNext in den übrigen Stunden.
    const plattform = istPlattformLauf(controller.scheduledTime)
    if (!plattform) {
      try {
        if (env.DB && (await offeneTeamsFuerTageslauf(env.DB, new Date(controller.scheduledTime), 1)).length === 0) return
      } catch (err) {
        logger.warn('Tageslauf: Vorabprüfung fehlgeschlagen, Route wird trotzdem aufgerufen', err, {
          handler: 'scheduled',
        })
      }
    }
    const url = new URL(CRON_DAILY_PATH, 'https://cron.internal')
    if (plattform) url.searchParams.set('plattform', '1')
    ctx.waitUntil(
      handler.fetch(
        new Request(url.toString(), {
          method: 'GET',
          headers: { Authorization: `Bearer ${secret}` },
        }),
        env,
        ctx
      )
    )
  },
} satisfies ExportedHandler<WorkerEnv>
