import type { D1Database } from '@cloudflare/workers-types'
// R2Bucket bewusst als globaler Typ (wie in worker.ts) – der importierte ist dazu nicht kompatibel
import { buildBackupBundle } from './export-bundle'

/**
 * Regelmäßiges D1-Backup nach R2 (Cron in `worker.ts`, #252).
 *
 * - Komplettexport inkl. Auth-Tabellen als `backup.json`-kompatibles JSON – die Datei lässt sich
 *   direkt unter Einstellungen → Datensicherung wieder importieren.
 * - Ablage im Foto-Bucket unter eigenem Präfix; die Foto-Sicherung arbeitet nur mit Schlüsseln aus
 *   `campingplatz_fotos` und sieht diese Objekte nicht.
 * - Rotation: die letzten {@link KEEP_DAILY} Sicherungen plus je die neueste der letzten
 *   {@link KEEP_MONTHLY} Monate.
 * - Bewusst ohne Kompression: spart CPU-Zeit (Free-Tier), die DB ist nur wenige MB groß.
 */

export const D1_BACKUP_PREFIX = 'backups/d1/'
export const KEEP_DAILY = 14
export const KEEP_MONTHLY = 6

export interface ScheduledBackupResult {
  key: string
  jsonChars: number
  tables: number
  rows: number
  warnings: string[]
  deleted: string[]
  durationMs: number
}

/** `backups/d1/camping-backup-2026-11-21T03-00-00Z.json` – lexikografisch = zeitlich sortiert */
export function backupKeyFor(date: Date): string {
  const ts = date.toISOString().slice(0, 19).replace(/:/g, '-')
  return `${D1_BACKUP_PREFIX}camping-backup-${ts}Z.json`
}

/**
 * Welche Schlüssel dürfen weg? Erwartet nur Backup-Schlüssel (gleiches Namensschema).
 * Behalten: die neuesten `keepDaily` plus die jeweils neueste Sicherung der letzten `keepMonthly` Monate.
 */
export function selectBackupsToDelete(
  keys: string[],
  keepDaily = KEEP_DAILY,
  keepMonthly = KEEP_MONTHLY
): string[] {
  const sorted = [...keys].sort().reverse() // neueste zuerst
  const keep = new Set(sorted.slice(0, keepDaily))
  const monthsSeen = new Set<string>()
  for (const key of sorted) {
    const month = key.slice(D1_BACKUP_PREFIX.length + 'camping-backup-'.length).slice(0, 7) // YYYY-MM
    if (monthsSeen.has(month)) continue
    if (monthsSeen.size >= keepMonthly) break
    monthsSeen.add(month)
    keep.add(key)
  }
  return sorted.filter((k) => !keep.has(k))
}

async function listBackupKeys(bucket: R2Bucket): Promise<string[]> {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix: D1_BACKUP_PREFIX, cursor })
    for (const obj of page.objects) keys.push(obj.key)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return keys
}

export async function runScheduledD1Backup(
  db: D1Database,
  bucket: R2Bucket,
  now: Date = new Date()
): Promise<ScheduledBackupResult> {
  const started = Date.now()
  const { bundle, warnings } = await buildBackupBundle(db, 'plattform', { includeAuth: true })

  let rows = 0
  for (const t of Object.values(bundle.data)) rows += t.length
  const body = JSON.stringify(bundle)
  const key = backupKeyFor(now)

  await bucket.put(key, body, {
    httpMetadata: { contentType: 'application/json' },
    customMetadata: {
      formatVersion: String(bundle.meta.formatVersion),
      tables: String(Object.keys(bundle.data).length),
      rows: String(rows),
    },
  })

  const existing = await listBackupKeys(bucket)
  const toDelete = selectBackupsToDelete(existing.includes(key) ? existing : [...existing, key])
  // R2 erlaubt bis zu 1000 Schlüssel pro delete-Aufruf
  for (let i = 0; i < toDelete.length; i += 1000) {
    await bucket.delete(toDelete.slice(i, i + 1000))
  }

  return {
    key,
    jsonChars: body.length,
    tables: Object.keys(bundle.data).length,
    rows,
    warnings,
    deleted: toDelete,
    durationMs: Date.now() - started,
  }
}
