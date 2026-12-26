/**
 * D1-/R2-Zugriff und gemeinsame DB-Hilfsfunktionen
 */

import type { D1Database, R2Bucket } from '@cloudflare/workers-types'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { teamBucket, type TeamBucket } from '@/lib/r2-team'

export interface CloudflareEnv {
  DB: D1Database
  PACKING_SYNC_DO?: DurableObjectNamespace
  CAMPING_PHOTOS?: R2Bucket
  GOOGLE_MAPS_API_KEY?: string
  /** Basis der Buchungsimport-Adresse, z. B. `buchung@example.de` – je Team mit `+<token>` (#409) */
  BUCHUNGSMAIL_ADRESSE?: string
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?: string
  JWT_SECRET?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
  OPENROUTER_API_KEY?: string
  /** E-Mail-Versand (#353, #535): `none` (Standard) oder `http`, siehe `lib/mail/mail-transport.ts` */
  MAIL_TRANSPORT?: string
  MAIL_HTTP_PROVIDER?: string
  MAIL_HTTP_API_KEY?: string
  MAIL_FROM?: string
  /** Öffentliche Adresse der App – Pflicht für Links in E-Mails (#535) */
  NEXT_PUBLIC_APP_URL?: string
  /** Kontakt für Auskunft/Löschung auf der Seite /datenschutz (#411), z. B. eine E-Mail-Adresse */
  DATENSCHUTZ_KONTAKT?: string
  /** Fine-grained PAT für Feedback-Issues (Issues R/W) */
  GITHUB_TOKEN?: string
  /** owner/repo, Default PlhsBeatz/camping-checkliste */
  GITHUB_REPO?: string
}

/**
 * D1 aus OpenNext-/Wrangler-Kontext laden.
 *
 * Unter `next dev` steht die Bindung oft erst nach `getCloudflareContext({ async: true })`
 * zur Verfügung (Wrangler `getPlatformProxy`). Der synchrone Zugriff schlägt dort fehl —
 * daher immer mit `await getDB(...)` in Route Handlers verwenden.
 */
export async function getDB(env?: CloudflareEnv): Promise<D1Database> {
  try {
    const { env: cloudflareEnv } = await getCloudflareContext({ async: true })
    if (cloudflareEnv?.DB) {
      return cloudflareEnv.DB as unknown as D1Database
    }
  } catch {
    /* ohne Worker-Kontext */
  }

  if (env?.DB) {
    return env.DB
  }

  const processEnv = process.env as unknown as CloudflareEnv
  if (processEnv?.DB) {
    return processEnv.DB
  }

  throw new Error(
    'D1 Database binding "DB" not found. Bitte stellen Sie sicher, dass die Datenbank im Cloudflare Dashboard korrekt an den Worker gebunden ist.'
  )
}

/** Bucket-Zugriff des aktiven Teams mit Präfixprüfung (#407) – für alle teambezogenen Dateien */
export async function getTeamR2(env: CloudflareEnv | undefined, mandantId: string): Promise<TeamBucket | null> {
  const bucket = await getCampingPhotosR2(env)
  return bucket ? teamBucket(bucket, mandantId) : null
}

export async function getCampingPhotosR2(env?: CloudflareEnv): Promise<R2Bucket | null> {
  try {
    const { env: cloudflareEnv } = await getCloudflareContext({ async: true })
    const b = (cloudflareEnv as CloudflareEnv | undefined)?.CAMPING_PHOTOS
    if (b) return b as R2Bucket
  } catch {
    /* lokal ohne Worker */
  }
  if (env?.CAMPING_PHOTOS) return env.CAMPING_PHOTOS
  const processEnv = process.env as unknown as CloudflareEnv
  return processEnv?.CAMPING_PHOTOS ?? null
}

const d1TableColumnsCache = new WeakMap<D1Database, Map<string, Set<string>>>()

/** PRAGMA-Spaltenliste (gecached), z. B. wenn ältere lokale D1 ohne Migrations-Säule `anzahl` in `packlisten_eintrag_mitreisende`. */
export async function getD1TableColumnNames(db: D1Database, table: string): Promise<Set<string>> {
  let m = d1TableColumnsCache.get(db)
  if (!m) {
    m = new Map()
    d1TableColumnsCache.set(db, m)
  }
  const hit = m.get(table)
  if (hit) return hit
  try {
    const r = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    const set = new Set((r.results ?? []).map((x) => x.name).filter(Boolean))
    m.set(table, set)
    return set
  } catch {
    m.set(table, new Set())
    return new Set()
  }
}
