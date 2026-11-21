/**
 * R2-Verweise in Backup-Daten – ohne Worker-Abhängigkeiten, damit Browser (ZIP-Bau)
 * und API-Routen dieselbe Logik nutzen.
 */

/** Tabellen mit Spalte `r2_object_key` (alle im Bucket CAMPING_PHOTOS) */
export const R2_KEY_TABLES = [
  'campingplatz_fotos',
  'optimierungen_fotos',
  'wohnwagen_katalog',
  'booking_import_pending',
  'urlaub_campingplatz_emails',
] as const

/** Sortierte, eindeutige R2-Keys aller Tabellen in `data` */
export function collectR2KeysFromBackupData(data: Record<string, unknown>): string[] {
  const keys = new Set<string>()
  for (const table of R2_KEY_TABLES) {
    const rows = data[table]
    if (!Array.isArray(rows)) continue
    for (const r of rows) {
      if (!r || typeof r !== 'object') continue
      const k = (r as Record<string, unknown>).r2_object_key
      if (typeof k === 'string' && k.trim().length > 0) keys.add(k.trim())
    }
  }
  return [...keys].sort((a, b) => a.localeCompare(b))
}

/** Grobe Plausibilitätsprüfung für Keys aus Query-Parametern bzw. ZIP-Pfaden */
export function isPlausibleR2Key(key: string): boolean {
  if (key.length === 0 || key.length > 512) return false
  if (key.startsWith('/') || key.includes('\\') || key.split('/').includes('..')) return false
  return !/[\u0000-\u001f\u007f]/.test(key)
}
