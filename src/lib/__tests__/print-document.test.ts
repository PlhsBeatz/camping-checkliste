import { describe, expect, it } from 'vitest'
import {
  ABREISETAG_SECTION,
  DEFAULT_PACKLISTE_PRINT_OPTIONS,
  FEST_INSTALLIERT_SECTION,
  GEMEINSAM_SECTION,
  buildPacklistePrint,
  packlisteGruppen,
  type PacklistePrintOptions,
} from '@/lib/packliste-print'
import { buildChecklistePrint, DEFAULT_CHECKLISTE_PRINT_OPTIONS } from '@/lib/checkliste-print'
import type { EquipmentItem, PackingItem } from '@/lib/db/types'

const vacation = { titel: 'Ostsee', startdatum: '2027-07-09', enddatum: '2027-07-23' }

let n = 0
const item = (p: Partial<PackingItem>): PackingItem => ({
  id: `i${++n}`,
  packliste_id: 'p',
  gegenstand_id: 'g',
  anzahl: 1,
  gepackt: false,
  mitreisenden_typ: 'pauschal',
  was: 'X',
  kategorie: 'Küche',
  hauptkategorie: 'Wohnwagen',
  created_at: '',
  ...p,
})

const anna = { mitreisender_id: 'a', mitreisender_name: 'Anna', gepackt: true }
const ben = { mitreisender_id: 'b', mitreisender_name: 'Ben', gepackt: false }

const items: PackingItem[] = [
  item({ was: 'Topf', transport_name: 'Wohnwagen', orderHk: 1, orderK: 1 }),
  item({ was: 'Gaskocher', gepackt: true, status: 'Immer gepackt', transport_name: 'Wohnwagen' }),
  item({
    was: 'Jacke',
    kategorie: 'Kleidung',
    hauptkategorie: 'Personen',
    mitreisenden_typ: 'alle',
    transport_name: 'Auto',
    mitreisende: [anna, { ...ben, transport_name: 'Wohnwagen' }],
    orderHk: 2,
  }),
  item({ was: 'Kühlbox', erst_abreisetag_gepackt: true, transport_name: 'Auto' }),
]

const build = (o: Partial<PacklistePrintOptions>, extra?: Parameters<typeof buildPacklistePrint>[3]) =>
  buildPacklistePrint(vacation, items, { ...DEFAULT_PACKLISTE_PRINT_OPTIONS, ...o }, extra)

const titles = (doc: ReturnType<typeof build>) => doc.sections.map((s) => s.title)
const texts = (doc: ReturnType<typeof build>) =>
  doc.sections.flatMap((s) => s.blocks.flatMap((b) => b.entries.map((e) => e.text)))

describe('packliste-print', () => {
  it('gruppiert nach Kategorie und legt den Abreisetag in einen eigenen Abschnitt', () => {
    const doc = build({})
    expect(titles(doc)).toEqual(['Wohnwagen', 'Personen', ABREISETAG_SECTION])
    // Fortschritt: Topf, Gaskocher ✓, Anna ✓, Ben, Kühlbox
    expect([doc.done, doc.total]).toEqual([2, 5])
  })

  it('verteilt Personen-Einträge nach eigenem Transportmittel', () => {
    const doc = build({ groupBy: 'transport', abreisetag: 'gemischt' })
    expect(titles(doc)).toEqual(['Auto', 'Wohnwagen'])
    const auto = doc.sections[0]!.blocks.flatMap((b) => b.entries)
    expect(auto.map((e) => e.text)).toEqual(['Jacke', 'Kühlbox'])
    expect(auto[0]!.personen.map((p) => p.name)).toEqual(['Anna'])
  })

  it('gruppiert nach Person mit „Gemeinsam“ am Ende', () => {
    const doc = build({ groupBy: 'person', abreisetag: 'gemischt' })
    expect(titles(doc)).toEqual(['Anna', 'Ben', GEMEINSAM_SECTION])
  })

  it('filtert Person, Offenes und „Immer gepackt“', () => {
    expect(texts(build({ personId: 'b' }))).toEqual(['Jacke'])
    expect(texts(build({ onlyOpen: true }))).toEqual(['Topf', 'Jacke', 'Kühlbox'])
    expect(texts(build({ hideImmerGepackt: true }))).not.toContain('Gaskocher')
    expect(texts(build({ abreisetag: 'nur' }))).toEqual(['Kühlbox'])
  })

  it('hängt fest Installiertes als Info an', () => {
    const fest = [{ was: 'Markise', kategorie_titel: 'Außen', standard_anzahl: 1 } as EquipmentItem]
    const doc = build({ showFestInstalliert: true }, { festInstalliert: fest })
    const section = doc.sections.find((s) => s.title === FEST_INSTALLIERT_SECTION)!
    expect(section.blocks[0]!.entries[0]).toMatchObject({ text: 'Markise', info: true })
    expect(doc.total).toBe(5)
  })

  it('filtert nach verantwortlicher Gruppe', () => {
    const grouped = [
      item({ was: 'Grill', verantwortliche_gruppe_id: 'g1', verantwortliche_gruppe_name: 'Müllers' }),
      item({ was: 'Zelt', verantwortliche_gruppe_id: 'g2', verantwortliche_gruppe_name: 'Schmidts' }),
      item({ was: 'Schuhe', mitreisenden_typ: 'alle', mitreisende: [anna, ben] }),
    ]
    const personGruppe = new Map([
      ['a', 'g1'],
      ['b', 'g2'],
    ])
    expect(packlisteGruppen(grouped, personGruppe).map((g) => g.name)).toEqual(['Müllers', 'Schmidts'])
    const doc = buildPacklistePrint(
      vacation,
      grouped,
      { ...DEFAULT_PACKLISTE_PRINT_OPTIONS, gruppeId: 'g1' },
      { personGruppe }
    )
    const entries = doc.sections.flatMap((s) => s.blocks.flatMap((b) => b.entries))
    expect(entries.map((e) => e.text)).toEqual(['Grill', 'Schuhe'])
    expect(entries[1]!.personen.map((p) => p.name)).toEqual(['Anna'])
  })
})

describe('checkliste-print', () => {
  it('sortiert Kategorien und blendet Erledigtes aus', () => {
    const list = {
      id: 'c',
      titel: 'Abfahrt',
      reihenfolge: 0,
      hub_anlass: null,
      created_at: '',
      kategorien: [
        { id: 'k2', checklist_id: 'c', titel: 'Außen', reihenfolge: 2, created_at: '', eintraege: [
          { id: 'e1', checklist_id: 'c', kategorie_id: 'k2', text: 'Stützen hoch', reihenfolge: 0, erledigt: true, created_at: '' },
        ] },
        { id: 'k1', checklist_id: 'c', titel: 'Innen', reihenfolge: 1, created_at: '', eintraege: [
          { id: 'e2', checklist_id: 'c', kategorie_id: 'k1', text: 'Fenster zu', reihenfolge: 0, erledigt: false, created_at: '' },
        ] },
      ],
    } as unknown as Parameters<typeof buildChecklistePrint>[0]
    const doc = buildChecklistePrint(list, DEFAULT_CHECKLISTE_PRINT_OPTIONS)
    expect(doc.sections.map((s) => s.title)).toEqual(['Innen', 'Außen'])
    expect([doc.done, doc.total]).toEqual([1, 2])
    const open = buildChecklistePrint(list, { ...DEFAULT_CHECKLISTE_PRINT_OPTIONS, onlyOpen: true })
    expect(open.sections.map((s) => s.title)).toEqual(['Innen'])
  })
})
