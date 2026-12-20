import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { schemaDb } from './helpers/sqlite-d1'
import { LAENDER_CODES, LAND_NAMEN_DE, normalisiereLand } from '@/lib/laender'

const MIGRATION = '0098_laender_iso_codes.sql'
const SQL = () => readFileSync(join(process.cwd(), 'migrations', MIGRATION), 'utf8')

/** #415: Ländernamen → ISO-Codes, unbekannte Werte bleiben */
describe(`Migration ${MIGRATION}`, () => {
  function migriere(werte: string[]): Record<string, string | null> {
    const db = schemaDb({ bis: MIGRATION })
    const cp = db.prepare(
      `INSERT INTO campingplaetze (id, name, land, ort, platz_typ) VALUES (?, 'Platz', ?, 'Ort', 'Urlaubsplatz')`
    )
    werte.forEach((w, i) => cp.run(`c${i}`, w))
    db.exec(SQL())
    const zeilen = db.prepare(`SELECT id, land FROM campingplaetze ORDER BY rowid`).all() as { id: string; land: string }[]
    return Object.fromEntries(zeilen.map((z, i) => [werte[i] as string, z.land]))
  }

  it('wandelt deutsche, englische und abgekürzte Namen um', () => {
    expect(
      migriere(['Deutschland', 'Österreich', 'Niederlande', 'Germany', ' italy ', 'de', 'DK', 'Vereinigtes Königreich', 'uk', 'Großbritannien', 'österreich'])
    ).toEqual({
      Deutschland: 'DE',
      Österreich: 'AT',
      Niederlande: 'NL',
      Germany: 'DE',
      ' italy ': 'IT',
      de: 'DE',
      DK: 'DK',
      'Vereinigtes Königreich': 'GB',
      uk: 'GB',
      Großbritannien: 'GB',
      österreich: 'AT',
    })
  })

  it('lässt unbekannte Werte unverändert', () => {
    expect(migriere(['Atlantis', 'Bodensee-Region'])).toEqual({ Atlantis: 'Atlantis', 'Bodensee-Region': 'Bodensee-Region' })
  })

  it('stellt auch Rastplätze um', () => {
    const db = schemaDb({ bis: MIGRATION })
    db.exec(`INSERT INTO rastplaetze (id, name, bewertung, kategorie, lat, lng, land) VALUES ('r1', 'Rast', 'empfehlung', 'rastplatz', 50, 8, 'Frankreich'), ('r2', 'Ohne', 'no_go', 'rastplatz', 50, 8, NULL)`)
    db.exec(SQL())
    expect(db.prepare(`SELECT id, land FROM rastplaetze ORDER BY id`).all()).toEqual([
      { id: 'r1', land: 'FR' },
      { id: 'r2', land: null },
    ])
  })

  it('deckt jeden deutschen Namen der Länderauswahl ab – wie der Code beim Speichern', () => {
    const namen = LAENDER_CODES.map((c) => LAND_NAMEN_DE[c] as string)
    const ergebnis = migriere(namen)
    for (const code of LAENDER_CODES) {
      const name = LAND_NAMEN_DE[code] as string
      expect(ergebnis[name], name).toBe(code)
      expect(normalisiereLand(name), name).toBe(code)
    }
  })
})
