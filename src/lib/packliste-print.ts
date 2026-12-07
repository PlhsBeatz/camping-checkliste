/**
 * Packliste → Druckdokument (#325): Gruppierung nach Kategorie, Transportmittel oder Person,
 * Filter (Person, Gruppe, nur Offenes, „Immer gepackt“), eigener Abschnitt „Am Abreisetag“.
 * Rein clientseitig – keine zusätzliche Server-Last.
 */
import type { EquipmentItem, PackingItem, PackingItemMitreisender, Vacation } from '@/lib/db/types'
import {
  DEFAULT_PRINT_LAYOUT,
  PrintSectionCollector,
  type PrintDocument,
  type PrintEntry,
  type PrintLayout,
  type PrintSection,
} from '@/lib/print-document'
import { compareText, formatDate } from '@/lib/i18n/format'

export type PacklisteGroupBy = 'kategorie' | 'transport' | 'person'
export type AbreisetagMode = 'gemischt' | 'abschnitt' | 'nur'

export interface PacklistePrintOptions extends PrintLayout {
  groupBy: PacklisteGroupBy
  /** Nur Einträge dieses Mitreisenden */
  personId: string | null
  /** Bei Mehrgruppen-Urlauben: nur diese verantwortliche Gruppe */
  gruppeId: string | null
  onlyOpen: boolean
  abreisetag: AbreisetagMode
  hideImmerGepackt: boolean
  showFestInstalliert: boolean
}

export const DEFAULT_PACKLISTE_PRINT_OPTIONS: PacklistePrintOptions = {
  ...DEFAULT_PRINT_LAYOUT,
  groupBy: 'kategorie',
  personId: null,
  gruppeId: null,
  onlyOpen: false,
  abreisetag: 'abschnitt',
  hideImmerGepackt: false,
  showFestInstalliert: false,
}

export interface PrintPreset<T> {
  id: string
  name: string
  options: Partial<T>
  builtin?: boolean
}

/** Mitgelieferte Voreinstellungen; eigene kommen per localStorage dazu. */
export const BUILTIN_PACKLISTE_PRESETS: PrintPreset<PacklistePrintOptions>[] = [
  { id: 'standard', name: 'Standard', options: {}, builtin: true },
  {
    id: 'beladen',
    name: 'Beladen',
    options: { groupBy: 'transport', hideImmerGepackt: true, abreisetag: 'abschnitt' },
    builtin: true,
  },
  {
    id: 'kinder',
    name: 'Kinder',
    options: { groupBy: 'person', large: true, columns: 1, onlyOpen: true },
    builtin: true,
  },
  {
    id: 'abreisetag',
    name: 'Abreisetag',
    options: { abreisetag: 'nur', onlyOpen: true, columns: 1 },
    builtin: true,
  },
]

/** Abschnittsnamen im Druck – die Seite reicht übersetzte Texte herein; Standard für Tests/Fallback */
export interface PacklistePrintLabels {
  abreisetag: string
  gemeinsam: string
  festInstalliert: string
  ohneTransport: string
  sonstiges: string
}

export const DEFAULT_PACKLISTE_PRINT_LABELS: PacklistePrintLabels = {
  abreisetag: 'Am Abreisetag',
  gemeinsam: 'Gemeinsam',
  festInstalliert: 'Fest installiert',
  ohneTransport: 'Ohne Transportmittel',
  sonstiges: 'Sonstiges',
}

export const ABREISETAG_SECTION = DEFAULT_PACKLISTE_PRINT_LABELS.abreisetag
export const GEMEINSAM_SECTION = DEFAULT_PACKLISTE_PRINT_LABELS.gemeinsam
export const FEST_INSTALLIERT_SECTION = DEFAULT_PACKLISTE_PRINT_LABELS.festInstalliert

export interface PacklistePrintContext {
  /** Mitreisender → Gruppe (für den Gruppenfilter bei Personen-Einträgen) */
  personGruppe?: Map<string, string | null | undefined>
  /** Ausrüstung mit Status „Fest Installiert“ (steht nicht auf der Packliste) */
  festInstalliert?: EquipmentItem[]
  /** Übersetzte Abschnittsnamen */
  labels?: PacklistePrintLabels
}

function sortItems(items: PackingItem[]): PackingItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        (a.item.orderHk ?? 9999) - (b.item.orderHk ?? 9999) ||
        (a.item.orderK ?? 9999) - (b.item.orderK ?? 9999) ||
        a.index - b.index
    )
    .map((x) => x.item)
}

const label = (s: string | null | undefined, fallback: string) => {
  const t = s?.trim()
  return t && t !== '—' ? t : fallback
}

/** Pauschaler Eintrag: gepackt-Status, ggf. bezogen auf die gefilterte Gruppe. */
function pauschalDone(item: PackingItem, gruppeId: string | null): boolean {
  const gruppen = item.gruppen ?? []
  if (gruppeId) {
    const g = gruppen.find((x) => x.gruppe_id === gruppeId)
    if (g) return Boolean(g.gepackt)
  }
  const modus = item.pauschal_gruppen_modus ?? 'einmal'
  if ((modus === 'pro_gruppe' || modus === 'ausgewaehlte_gruppen') && gruppen.length > 0) {
    return gruppen.every((g) => g.gepackt)
  }
  return Boolean(item.gepackt)
}

function pauschalInGruppe(item: PackingItem, gruppeId: string): boolean {
  const gruppen = item.gruppen ?? []
  if (gruppen.some((g) => g.gruppe_id === gruppeId)) return true
  if (item.verantwortliche_gruppe_id) return item.verantwortliche_gruppe_id === gruppeId
  // Offene Einträge ohne Zuständigkeit gehören allen Gruppen
  return gruppen.length === 0
}

/** Gruppen, die in der Packliste vorkommen (für den Filter; nur relevant ab 2). */
export function packlisteGruppen(
  items: PackingItem[],
  personGruppe?: Map<string, string | null | undefined>,
  gruppenNamen?: Map<string, string>,
  fallbackName = 'Gruppe'
): { id: string; name: string }[] {
  const out = new Map<string, string>()
  for (const item of items) {
    if (item.verantwortliche_gruppe_id) {
      out.set(item.verantwortliche_gruppe_id, item.verantwortliche_gruppe_name ?? '')
    }
    for (const g of item.gruppen ?? []) out.set(g.gruppe_id, g.gruppe_name ?? '')
    for (const p of item.mitreisende ?? []) {
      const gid = personGruppe?.get(p.mitreisender_id)
      if (gid && !out.has(gid)) out.set(gid, '')
    }
  }
  return [...out.entries()]
    .map(([id, name]) => ({ id, name: name || gruppenNamen?.get(id) || fallbackName }))
    .sort((a, b) => compareText(a.name, b.name))
}

/** Mitreisende, die in der Packliste vorkommen. */
export function packlistePersonen(items: PackingItem[]): { id: string; name: string }[] {
  const out = new Map<string, string>()
  for (const item of items) {
    if (item.mitreisenden_typ === 'pauschal') continue
    for (const p of item.mitreisende ?? []) out.set(p.mitreisender_id, p.mitreisender_name)
  }
  return [...out.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => compareText(a.name, b.name))
}

type Unit = {
  item: PackingItem
  /** null = pauschal */
  personen: PackingItemMitreisender[] | null
  done: boolean
}

export function buildPacklistePrint(
  vacation: Pick<Vacation, 'titel' | 'startdatum' | 'enddatum'>,
  items: PackingItem[],
  options: PacklistePrintOptions,
  ctx: PacklistePrintContext = {}
): PrintDocument {
  const o = options
  const L = ctx.labels ?? DEFAULT_PACKLISTE_PRINT_LABELS
  const units: Unit[] = []

  for (const item of sortItems(items)) {
    if (o.hideImmerGepackt && item.status === 'Immer gepackt') continue
    if (item.mitreisenden_typ === 'pauschal') {
      if (o.personId) continue
      if (o.gruppeId && !pauschalInGruppe(item, o.gruppeId)) continue
      units.push({ item, personen: null, done: pauschalDone(item, o.gruppeId) })
      continue
    }
    let personen = item.mitreisende ?? []
    if (o.personId) personen = personen.filter((p) => p.mitreisender_id === o.personId)
    if (o.gruppeId) {
      personen = personen.filter((p) => ctx.personGruppe?.get(p.mitreisender_id) === o.gruppeId)
    }
    if (personen.length === 0) continue
    units.push({ item, personen, done: personen.every((p) => p.gepackt) })
  }

  // Fortschritt über den gewählten Umfang (vor „Nur Offenes“ / Abreisetag-Filter)
  let total = 0
  let done = 0
  for (const u of units) {
    if (u.personen) {
      total += u.personen.length
      done += u.personen.filter((p) => p.gepackt).length
    } else {
      total += 1
      if (u.done) done += 1
    }
  }

  const main = new PrintSectionCollector()
  const abreise = new PrintSectionCollector()

  for (const u of units) {
    const isAbreise = Boolean(u.item.erst_abreisetag_gepackt)
    if (o.abreisetag === 'nur' && !isAbreise) continue
    let personen = u.personen
    if (o.onlyOpen) {
      if (personen) {
        personen = personen.filter((p) => !p.gepackt)
        if (personen.length === 0) continue
      } else if (u.done) {
        continue
      }
    }
    const target = o.abreisetag === 'abschnitt' && isAbreise ? abreise : main
    const hk = label(u.item.hauptkategorie, L.sonstiges)
    const k = label(u.item.kategorie, L.sonstiges)
    const note = u.item.bemerkung?.trim() || null

    if (target === abreise) {
      target.add(L.abreisetag, k, entryFor(u, personen, note))
      continue
    }

    if (o.groupBy === 'kategorie') {
      target.add(hk, k, entryFor(u, personen, note))
    } else if (o.groupBy === 'transport') {
      if (!personen) {
        target.add(label(u.item.transport_name, L.ohneTransport), hk, entryFor(u, null, note))
      } else {
        // Pro-Person-Transport kann abweichen → Eintrag ggf. in mehreren Fahrzeugen
        const byTransport = new Map<string, PackingItemMitreisender[]>()
        for (const p of personen) {
          const t = label(p.transport_name ?? u.item.transport_name, L.ohneTransport)
          byTransport.set(t, [...(byTransport.get(t) ?? []), p])
        }
        for (const [t, ps] of byTransport) target.add(t, hk, entryFor(u, ps, note))
      }
    } else if (!personen) {
      target.add(L.gemeinsam, k, entryFor(u, null, note))
    } else {
      for (const p of personen) {
        target.add(p.mitreisender_name, k, {
          text: u.item.was,
          anzahl: p.anzahl ?? u.item.anzahl,
          done: Boolean(p.gepackt),
          note,
          personen: [],
        })
      }
    }
  }

  const sortSections =
    o.groupBy === 'transport'
      ? lastSorter(L.ohneTransport)
      : o.groupBy === 'person'
        ? lastSorter(L.gemeinsam)
        : undefined
  const sections: PrintSection[] = main.toSections(sortSections)

  if (o.showFestInstalliert && o.abreisetag !== 'nur' && !o.personId) {
    const fest = new PrintSectionCollector()
    for (const e of ctx.festInstalliert ?? []) {
      fest.add(L.festInstalliert, label(e.kategorie_titel, L.sonstiges), {
        text: e.was,
        anzahl: e.standard_anzahl || 1,
        done: false,
        note: null,
        personen: [],
        info: true,
      })
    }
    sections.push(...fest.toSections())
  }
  sections.push(...abreise.toSections())

  return {
    title: vacation.titel,
    subtitle: `${formatDe(vacation.startdatum)} – ${formatDe(vacation.enddatum)}`,
    kind: 'packliste',
    total,
    done,
    sections,
  }
}

function entryFor(
  u: Unit,
  personen: PackingItemMitreisender[] | null,
  note: string | null
): PrintEntry {
  return {
    text: u.item.was,
    anzahl: u.item.anzahl,
    done: personen ? personen.every((p) => p.gepackt) : u.done,
    note,
    personen: (personen ?? []).map((p) => ({ name: p.mitreisender_name, done: Boolean(p.gepackt) })),
  }
}

function lastSorter(last: string) {
  return (a: string, b: string) =>
    a === last ? 1 : b === last ? -1 : compareText(a, b)
}

export function formatDe(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : formatDate(d)
}
