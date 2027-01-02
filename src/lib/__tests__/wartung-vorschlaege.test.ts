import { describe, expect, it } from 'vitest'
import {
  anlegeVorschlaege,
  fehlendeVorschlaege,
  vorschlagSchluessel,
  vorschlagZuName,
  WARTUNG_VORSCHLAEGE,
} from '@/lib/wartung-vorschlaege'
import { letzteAusNaechstem, naechsterTermin, spaeterMoeglichkeiten, urlaubAmTermin } from '@/lib/wartung-termin'
import type { FaelligkeitVorlage } from '@/lib/db/wartung'
import messages from '../../../messages/de.json'

const kombi = { id: 'k', name: 'Kombi', fahrzeugtyp: 'auto' }
const ww = { id: 'w', name: 'Wohnwagen', fahrzeugtyp: 'wohnwagen' }
const keys = (liste: { vorschlaege: { key: string }[] } | undefined) => liste?.vorschlaege.map((v) => v.key)

describe('fehlendeVorschlaege', () => {
  it('nennt leere Fahrzeuge zuerst und nur, was zum Fahrzeug passt', () => {
    const r = fehlendeVorschlaege([ww, kombi], [{ name: 'Gasprüfung', transport_id: 'w' }], [])
    expect(r.map((e) => [e.fahrzeug.id, e.leer])).toEqual([['k', true], ['w', false]])
    expect(keys(r[0])).toEqual(['tuev', 'inspektion', 'reifen'])
    expect(keys(r[1])).not.toContain('gaspruefung')
  })

  it('zählt Termine ohne Fahrzeug mit, außer sie nennen ein anderes', () => {
    const r = fehlendeVorschlaege(
      [kombi, ww],
      [{ name: 'TÜV Wohnwagen', transport_id: null }, { name: 'Neue Reifen', transport_id: null }],
      []
    )
    expect(keys(r.find((e) => e.fahrzeug.id === 'k'))).toEqual(['tuev', 'inspektion'])
    expect(keys(r.find((e) => e.fahrzeug.id === 'w'))).not.toContain('tuev')
  })

  it('lässt Ausgeblendetes und danach leere Fahrzeuge weg', () => {
    const weg = ['tuev', 'inspektion', 'reifen'].map((k) => vorschlagSchluessel('k', k))
    expect(fehlendeVorschlaege([kombi], [], weg)).toEqual([])
    expect(fehlendeVorschlaege([{ id: 'd', name: 'Dachbox', fahrzeugtyp: 'dachbox' }], [], [])).toEqual([])
  })
})

describe('Stichwörter', () => {
  it.each([
    ['Hauptuntersuchung (TÜV)', 'tuev'], ['HU Anhänger', 'tuev'], ['Gasprüfung G607', 'gaspruefung'],
    ['Gasschläuche tauschen', 'gasschlauch'], ['CO-Melder Batterie', 'comelder'], ['Reifen gewechselt', 'reifen'],
  ])('%s → %s', (name, key) => expect(vorschlagZuName(name, null)?.key).toBe(key))
  it.each(['Hubstützen fetten', 'Reifendruck', 'Kabel aus Costa'])('%s passt zu nichts', (name) =>
    expect(vorschlagZuName(name, null)).toBeNull()
  )
  it('hat zu jedem Eintrag Texte', () => {
    const texte = messages.wartung.vorschlag as Record<string, { name: string; kurz: string; hinweis: string }>
    for (const v of WARTUNG_VORSCHLAEGE) expect(texte[v.key]).toMatchObject({ name: expect.any(String), kurz: expect.any(String), hinweis: expect.any(String) })
    expect(Object.keys(texte)).toHaveLength(WARTUNG_VORSCHLAEGE.length)
  })
})

describe('anlegeVorschlaege', () => {
  const vorlage = (id: string, name: string, wert = 3) =>
    ({ id, name, kategorie: 'fahrzeug', typ: 'intervall', intervall_einheit: 'jahre', intervall_wert: wert }) as FaelligkeitVorlage

  it('übernimmt Werte passender Vorlagen und zeigt die übrigen als eigene', () => {
    const r = anlegeVorschlaege(kombi, [
      vorlage('1', 'TÜV Wohnwagen', 1), vorlage('2', 'TÜV Auto', 3), vorlage('3', 'Klimaanlage'), vorlage('4', 'Feuerlöscher'),
    ])
    expect(r.find((v) => v.key === 'tuev')).toMatchObject({ intervall_wert: 3, vorlage: { id: '2' } })
    expect(r.filter((v) => v.gruppe === 'eigene').map((v) => v.vorlage?.id)).toEqual(['3'])
    expect(anlegeVorschlaege(null, [vorlage('4', 'Feuerlöscher')]).find((v) => v.key === 'feuerloescher')?.vorlage?.id).toBe('4')
  })
})

describe('Termine rechnen', () => {
  it('rechnet vom nächsten Termin zurück', () => {
    const letzte = letzteAusNaechstem('2028-04-30', 'jahre', 2)
    expect(
      naechsterTermin({ typ: 'intervall', letzte_erledigung_am: letzte, intervall_einheit: 'jahre', intervall_wert: 2, intervall_rhythmus: 'monatsende' })
    ).toBe('2028-04-30')
  })

  const urlaub = { startdatum: '2026-07-19', abfahrtdatum: '2026-07-18', enddatum: '2026-08-01' }

  it('erkennt Termine im Urlaub', () => {
    expect(urlaubAmTermin('2026-07-31', [urlaub], '2026-07-14')).toEqual({ abfahrt: '2026-07-18', vorher: true })
    expect(urlaubAmTermin('2026-07-31', [urlaub], '2026-07-20')?.vorher).toBe(false)
    expect(urlaubAmTermin('2026-08-02', [urlaub], '2026-07-14')).toBeNull()
  })

  it('bietet „Später“ nur innerhalb der Grenzen an', () => {
    const normal = { naechste_faelligkeit: '2026-08-10', sicherheitsrelevant: false, warnung_tage_vorher: 30 }
    expect(spaeterMoeglichkeiten(normal, [urlaub], '2026-07-14')).toEqual({
      bis: '2026-08-10',
      optionen: [
        { art: 'nach_urlaub', datum: '2026-08-02' },
        { art: 'eine_woche', datum: '2026-07-21' },
        { art: 'woche_vorher', datum: '2026-08-03' },
      ],
    })
    const wichtig = { ...normal, sicherheitsrelevant: true }
    expect(spaeterMoeglichkeiten(wichtig, [urlaub], '2026-07-14')).toEqual({ bis: '2026-07-20', optionen: [] })
    expect(spaeterMoeglichkeiten(wichtig, [], '2026-07-20')).toBeNull()
    expect(spaeterMoeglichkeiten(normal, [], '2026-08-11')).toBeNull()
    expect(spaeterMoeglichkeiten(normal, [], '2026-06-01')).toBeNull()
  })
})
