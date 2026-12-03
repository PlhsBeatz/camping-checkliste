import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Wächter für `migrations/` (#248): Wrangler wendet Dateien in Namensreihenfolge an und merkt sich
 * nur den Dateinamen. Doppelte Nummern oder unnummerierte Dateien fallen deshalb erst auf, wenn eine
 * Umgebung sie in falscher Reihenfolge anwendet – so ist es mit `0080_packliste_share_links.sql`
 * (Staging/Dev, nie gemergt) passiert.
 */
const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

/** Historische Doppelungen – bereits überall angewendet, Dateinamen dürfen sich nicht ändern. */
const LEGACY_DUPLICATES: Record<string, string[]> = {
  '0002': ['0002_transport_mitreisenden.sql', '0002_transport_mitreisenden_v2.sql'],
  '0026': [
    '0026_mitreisende_spalten.sql',
    '0026_mitreisenden_gruppen_rollen.sql',
    '0026_users_einladungen_rollen.sql',
  ],
}

const sqlFiles = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql'))

describe('migrations/', () => {
  it('enthält nur nummerierte Dateien im Format NNNN_name.sql', () => {
    const invalid = sqlFiles.filter((f) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    expect(invalid).toEqual([])
  })

  it('vergibt jede Nummer nur einmal (außer den bekannten Altlasten)', () => {
    const byNumber = new Map<string, string[]>()
    for (const f of sqlFiles) {
      const nr = f.slice(0, 4)
      byNumber.set(nr, [...(byNumber.get(nr) ?? []), f])
    }
    const duplicates = [...byNumber.entries()]
      .filter(([, files]) => files.length > 1)
      .filter(([nr, files]) => JSON.stringify(files.sort()) !== JSON.stringify(LEGACY_DUPLICATES[nr]))
    expect(duplicates).toEqual([])
  })

  it('hat keine Lücken in der Nummerierung', () => {
    const numbers = [...new Set(sqlFiles.map((f) => Number(f.slice(0, 4))))].sort((a, b) => a - b)
    const missing = numbers.flatMap((n, i) => {
      const prev = numbers[i - 1]
      return prev !== undefined && n !== prev + 1 ? [n - 1] : []
    })
    expect(missing).toEqual([])
  })
})
