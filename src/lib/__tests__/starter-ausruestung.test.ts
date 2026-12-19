import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'
import {
  DETAILGRADE,
  REISEARTEN,
  STARTER_KATALOG,
  waehleStarterAusruestung,
  type KatalogArtikel,
} from '@/lib/katalog/starter-katalog'
import { importiereStarterAusruestung, onboardingUeberspringen } from '@/lib/db/starter-ausruestung'
import { zMengenRegel } from '@/lib/api-schemas'

/** Starter-Ausrüstung und Onboarding (#256) */
let raw: DatabaseSync
const B = 'team-b'

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('${B}', 'Neu')`)
})

const alleArtikel = (): KatalogArtikel[] => {
  const out: KatalogArtikel[] = []
  const lauf = (xs: KatalogArtikel[]) => xs.forEach((a) => (out.push(a), lauf(a.kinder ?? [])))
  STARTER_KATALOG.hauptkategorien.forEach((h) => h.kategorien.forEach((k) => lauf(k.artikel)))
  return out
}

describe('Katalog', () => {
  it('IDs sind eindeutig und schlicht, Mengenregeln gültig', () => {
    const artikel = alleArtikel()
    const ids = artikel.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/)
    for (const a of artikel) {
      expect(DETAILGRADE).toContain(a.detailgrad)
      for (const r of a.reisearten ?? []) expect(REISEARTEN).toContain(r)
      if (a.mengenregel) expect(zMengenRegel.safeParse(a.mengenregel).success).toBe(true)
    }
    // Titel je Kategorie eindeutig (sonst greift die Doppel-Erkennung beim Import)
    for (const h of STARTER_KATALOG.hauptkategorien)
      for (const k of h.kategorien) {
        const titel = waehleStarterAusruestung('wohnwagen', 'fein')
          .filter((x) => x.kategorie.id === k.id && x.hauptkategorie.id === h.id)
          .map((x) => x.artikel.titel)
        expect(new Set(titel).size).toBe(titel.length)
      }
  })

  it('feinerer Detailgrad ersetzt Sammelposten durch Kinder und liefert mehr', () => {
    for (const r of REISEARTEN) {
      const anzahl = (g: (typeof DETAILGRADE)[number]) => waehleStarterAusruestung(r, g).length
      expect(anzahl('grob')).toBeLessThan(anzahl('mittel'))
      expect(anzahl('mittel')).toBeLessThan(anzahl('fein'))
    }
    const titel = (g: 'grob' | 'fein') => waehleStarterAusruestung('wohnwagen', g).map((x) => x.artikel.id)
    expect(titel('grob')).toContain('abspannmaterial')
    expect(titel('fein')).not.toContain('abspannmaterial')
    expect(titel('fein')).toEqual(expect.arrayContaining(['fixclip', 'haken-wigo', 'heringe']))
    // Reiseart filtert: kein Zelt beim Wohnwagen, keine FixClips beim Zelt
    expect(titel('fein')).not.toContain('zelt')
    expect(waehleStarterAusruestung('zelt', 'fein').map((x) => x.artikel.id)).not.toContain('fixclip')
  })
})

describe('Import', () => {
  const zaehle = (sql: string) => (raw.prepare(sql).get() as { n: number }).n

  it('legt Kategorien und Gegenstände im Team an, mit Katalogverweis, und hakt das Onboarding ab', async () => {
    const auswahl = waehleStarterAusruestung('wohnwagen', 'mittel')
    const angelegt = await importiereStarterAusruestung(asD1(raw), B, auswahl)
    expect(angelegt).toBe(auswahl.length)
    expect(zaehle(`SELECT COUNT(*) AS n FROM ausruestungsgegenstaende WHERE mandant_id = '${B}'`)).toBe(auswahl.length)
    expect(zaehle(`SELECT COUNT(*) AS n FROM ausruestungsgegenstaende WHERE mandant_id = '${B}' AND katalog_artikel_id IS NULL`)).toBe(0)
    // Gegenstände hängen an Kategorien desselben Teams
    expect(
      zaehle(`SELECT COUNT(*) AS n FROM ausruestungsgegenstaende a JOIN kategorien k ON k.id = a.kategorie_id
              JOIN hauptkategorien h ON h.id = k.hauptkategorie_id
              WHERE a.mandant_id = '${B}' AND (k.mandant_id <> '${B}' OR h.mandant_id <> '${B}')`)
    ).toBe(0)
    const socken = raw
      .prepare(`SELECT mitreisenden_typ, mengenregel FROM ausruestungsgegenstaende WHERE mandant_id = ? AND katalog_artikel_id = 'socken'`)
      .get(B) as { mitreisenden_typ: string; mengenregel: string }
    expect(socken.mitreisenden_typ).toBe('alle')
    expect(JSON.parse(socken.mengenregel)).toMatchObject({ typ: 'pro_tag' })
    expect(raw.prepare(`SELECT onboarding_erledigt_am FROM mandanten WHERE id = ?`).get(B)).not.toEqual({ onboarding_erledigt_am: null })
  })

  it('wiederholter Import legt nichts doppelt an, nutzt vorhandene Kategorien und lässt andere Teams unberührt', async () => {
    const vorherA = zaehle(`SELECT COUNT(*) AS n FROM ausruestungsgegenstaende WHERE mandant_id = '${A}'`)
    await importiereStarterAusruestung(asD1(raw), B, waehleStarterAusruestung('wohnwagen', 'grob'))
    const fein = waehleStarterAusruestung('wohnwagen', 'fein')
    const zweiter = await importiereStarterAusruestung(asD1(raw), B, fein)
    const grobIds = new Set(waehleStarterAusruestung('wohnwagen', 'grob').map((x) => x.artikel.id))
    expect(zweiter).toBe(fein.filter((x) => !grobIds.has(x.artikel.id)).length)
    expect(await importiereStarterAusruestung(asD1(raw), B, fein)).toBe(0)
    expect(zaehle(`SELECT COUNT(*) - COUNT(DISTINCT titel) AS n FROM hauptkategorien WHERE mandant_id = '${B}'`)).toBe(0)
    expect(zaehle(`SELECT COUNT(*) AS n FROM ausruestungsgegenstaende WHERE mandant_id = '${A}'`)).toBe(vorherA)
  })

  it('Bestandsteams gelten als erledigt, Überspringen hakt neue Teams ab', async () => {
    expect(raw.prepare(`SELECT onboarding_erledigt_am IS NOT NULL AS erledigt FROM mandanten WHERE id = ?`).get(A)).toEqual({ erledigt: 1 })
    expect(raw.prepare(`SELECT onboarding_erledigt_am FROM mandanten WHERE id = ?`).get(B)).toEqual({ onboarding_erledigt_am: null })
    await onboardingUeberspringen(asD1(raw), B)
    expect(raw.prepare(`SELECT onboarding_erledigt_am IS NOT NULL AS erledigt FROM mandanten WHERE id = ?`).get(B)).toEqual({ erledigt: 1 })
  })
})
