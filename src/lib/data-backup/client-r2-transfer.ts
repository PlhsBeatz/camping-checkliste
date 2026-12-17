/**
 * Datensicherung mit Bildern im Browser (#287).
 *
 * Der Worker darf im Free-Tier pro Request nur wenig CPU/Speicher nutzen. Deshalb packt bzw.
 * entpackt der Browser die ZIP; der Server reicht über `/api/admin/data-backup/r2` nur einzelne
 * Dateien durch. Das ZIP-Format bleibt unverändert (backup.json, export-meta.json, r2/<key>).
 */
import { buildBackupZipBuffer } from './backup-zip'
import { collectR2KeysFromBackupData } from './r2-keys'

const R2_ENDPOINT = '/api/admin/data-backup/r2'
/**
 * Parallele Einzel-Requests – schont Browser und Worker gleichermaßen. Bewusst klein: Jeder Request
 * kostet im Worker Auth + Routing; bei ~170 Dateien führten Spitzen gleichzeitiger Requests auf dem
 * Free Tier zu 1102 (`exceededCpu`). Lieber etwas länger warten als abgebrochene Downloads.
 */
export const R2_TRANSFER_PARALLEL = 2

export type TransferProgress = (done: number, total: number) => void

/** Arbeitet `items` mit höchstens `limit` gleichzeitig laufenden `worker`-Aufrufen ab. */
export async function runPool<T>(
  items: T[],
  worker: (item: T) => Promise<void>,
  onDone?: () => void,
  limit = R2_TRANSFER_PARALLEL
) {
  let next = 0
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!
      await worker(item)
      onDone?.()
    }
  })
  await Promise.all(runners)
}

async function errorText(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: string }
    if (j.error) return j.error
  } catch {
    /* kein JSON */
  }
  return `HTTP ${res.status}`
}

/**
 * Lädt alle in `bundle.data` referenzierten R2-Dateien einzeln und baut eine ZIP.
 */
export async function buildBackupZipInBrowser(
  bundle: { data?: Record<string, unknown> },
  serverWarnings: string[],
  onProgress?: TransferProgress
): Promise<{ zip: Uint8Array; total: number; included: number; warnings: string[] }> {
  const keys = collectR2KeysFromBackupData(bundle.data ?? {})
  const warnings = [...serverWarnings]
  const files: { key: string; data: Uint8Array }[] = []
  const contentTypes: Record<string, string> = {}
  let done = 0
  onProgress?.(0, keys.length)

  await runPool(
    keys,
    async (key) => {
      try {
        const res = await fetch(`${R2_ENDPOINT}?key=${encodeURIComponent(key)}`)
        if (!res.ok) {
          warnings.push(`R2 ${key}: ${await errorText(res)}`)
          return
        }
        const ct = res.headers.get('content-type')
        if (ct) contentTypes[key] = ct
        files.push({ key, data: new Uint8Array(await res.arrayBuffer()) })
      } catch (e) {
        warnings.push(`R2 ${key}: ${e instanceof Error ? e.message : String(e)}`)
      }
    },
    () => onProgress?.(++done, keys.length)
  )

  if (keys.length > 0) {
    warnings.push(`R2: ${files.length}/${keys.length} Datei(en) in der Sicherung.`)
  }
  files.sort((a, b) => a.key.localeCompare(b.key))
  const zip = await buildBackupZipBuffer({
    bundle,
    warnings,
    r2Files: files,
    r2ContentTypes: contentTypes,
    level: 0,
  })
  return { zip, total: keys.length, included: files.length, warnings }
}

/**
 * Lädt die R2-Dateien einer entpackten Sicherung einzeln hoch (nach dem Daten-Import).
 */
export async function uploadR2FilesFromBackup(
  files: Map<string, Uint8Array>,
  contentTypes: Record<string, string>,
  onProgress?: TransferProgress
): Promise<{ written: number; errors: string[] }> {
  const entries = [...files.entries()]
  const errors: string[] = []
  let written = 0
  let done = 0
  onProgress?.(0, entries.length)

  await runPool(
    entries,
    async ([key, data]) => {
      try {
        const res = await fetch(`${R2_ENDPOINT}?key=${encodeURIComponent(key)}`, {
          method: 'PUT',
          headers: { 'Content-Type': contentTypes[key] ?? contentTypeFromExtension(key) },
          body: new Blob([new Uint8Array(data)]),
        })
        if (res.ok) written++
        else errors.push(`R2 ${key}: ${await errorText(res)}`)
      } catch (e) {
        errors.push(`R2 ${key}: ${e instanceof Error ? e.message : String(e)}`)
      }
    },
    () => onProgress?.(++done, entries.length)
  )
  return { written, errors }
}

function contentTypeFromExtension(key: string): string {
  const lower = key.toLowerCase()
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.eml')) return 'message/rfc822'
  return 'application/octet-stream'
}
