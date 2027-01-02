/**
 * Ausrüstungsimport (#324) – reine Funktionen, laufen im Browser:
 * Text/CSV parsen, Spalten- und Wertezuordnung, Zeilen prüfen, Dubletten, Request bauen.
 * Excel lesen/schreiben liegt getrennt in `equipment-import-xlsx.ts` (dynamisch geladen).
 */
import { parseWeightInput } from '@/lib/utils'

export const IMPORT_MAX_ROWS = 500

export const EQUIPMENT_STATUS_VALUES = [
  'Normal',
  'Immer gepackt',
  'Fest Installiert',
  'Ausgemustert',
] as const
export type EquipmentStatus = (typeof EQUIPMENT_STATUS_VALUES)[number]

export const MITREISENDEN_TYPEN = ['pauschal', 'alle', 'ausgewaehlte'] as const
export type MitreisendenTyp = (typeof MITREISENDEN_TYPEN)[number]
export const MITREISENDEN_TYP_LABELS: Record<MitreisendenTyp, string> = {
  pauschal: 'Pauschal',
  alle: 'Alle',
  ausgewaehlte: 'Ausgewählte',
}

// ---------------------------------------------------------------------------
// Felder & Spaltenzuordnung
// ---------------------------------------------------------------------------

export const IMPORT_FIELDS = [
  { key: 'was', label: 'Gegenstand', aliases: ['was', 'gegenstand', 'name', 'bezeichnung', 'artikel', 'item'] },
  { key: 'hauptkategorie', label: 'Hauptkategorie', aliases: ['hauptkategorie', 'bereich', 'oberkategorie', 'main category'] },
  { key: 'kategorie', label: 'Kategorie', aliases: ['kategorie', 'unterkategorie', 'category', 'gruppe'] },
  { key: 'transport', label: 'Transportmittel', aliases: ['transportmittel', 'transport', 'fahrzeug', 'wo', 'verstaut in', 'ort'] },
  { key: 'einzelgewicht', label: 'Gewicht (kg)', aliases: ['gewicht', 'gewicht (kg)', 'gewicht kg', 'einzelgewicht', 'kg', 'weight'] },
  { key: 'standard_anzahl', label: 'Anzahl', aliases: ['anzahl', 'menge', 'stück', 'stk', 'qty', 'standard_anzahl'] },
  { key: 'status', label: 'Status', aliases: ['status'] },
  { key: 'details', label: 'Details', aliases: ['details', 'beschreibung', 'notiz', 'notizen', 'bemerkung', 'kommentar'] },
  { key: 'is_standard', label: 'Immer dabei', aliases: ['immer dabei', 'standard', 'als standard', 'immer'] },
  { key: 'erst_abreisetag', label: 'Erst am Abreisetag', aliases: ['erst am abreisetag', 'abreisetag', 'am abreisetag', 'zuletzt'] },
  { key: 'mitreisenden_typ', label: 'Mitreisenden-Typ', aliases: ['mitreisenden-typ', 'mitreisenden typ', 'mitreisendentyp', 'typ', 'pro person'] },
  { key: 'mitreisende', label: 'Mitreisende (Namensliste)', aliases: ['mitreisende', 'personen', 'für', 'fuer', 'wer'] },
  { key: 'tags', label: 'Tags', aliases: ['tags', 'tag', 'schlagworte'] },
  { key: 'links', label: 'Links', aliases: ['links', 'link', 'url', 'urls'] },
  { key: 'anschaffungsdatum', label: 'Anschaffungsdatum', aliases: ['anschaffungsdatum', 'gekauft', 'kaufdatum', 'angeschafft'] },
] as const

export type ImportField = (typeof IMPORT_FIELDS)[number]['key']

/** Ziel einer Quellspalte: Feld, Mitreisender (Spalte mit „x“) oder ignorieren. */
export type ColumnTarget =
  | { kind: 'field'; field: ImportField }
  | { kind: 'person'; mitreisenderId: string }
  | { kind: 'ignore' }

export interface ParsedTable {
  headers: string[]
  rows: string[][]
}

/** Trennzeichen anhand der ersten Zeile raten (Excel DE: `;`, Zwischenablage: Tab). */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const counts = ['\t', ';', ','].map((d) => ({ d, n: firstLine.split(d).length - 1 }))
  counts.sort((a, b) => b.n - a.n)
  return counts[0]!.n > 0 ? counts[0]!.d : ';'
}

/** RFC-4180-naher Parser: Anführungszeichen, `""`-Escapes, Zeilenumbrüche in Feldern, BOM. */
export function parseDelimited(input: string, delimiter = detectDelimiter(input)): ParsedTable {
  const text = input.replace(/^﻿/, '')
  const records: string[][] = []
  let field = ''
  let record: string[] = []
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"' && field === '') {
      inQuotes = true
    } else if (ch === delimiter) {
      record.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      record.push(field)
      records.push(record)
      record = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field !== '' || record.length > 0) {
    record.push(field)
    records.push(record)
  }
  return toTable(records)
}

/** Leere Zeilen entfernen, erste Zeile als Kopf. */
export function toTable(records: string[][]): ParsedTable {
  const nonEmpty = records.filter((r) => r.some((c) => String(c ?? '').trim() !== ''))
  const [headerRow, ...rows] = nonEmpty
  const width = Math.max(headerRow?.length ?? 0, ...rows.map((r) => r.length))
  const headers = Array.from({ length: width }, (_, i) => String(headerRow?.[i] ?? '').trim())
  return {
    headers: headers.map((h, i) => h || `Spalte ${i + 1}`),
    rows: rows.map((r) => Array.from({ length: width }, (_, i) => String(r[i] ?? '').trim())),
  }
}

/**
 * Kodierung von CSV-Dateien: UTF-8 strikt, sonst windows-1252 (Excel speichert CSV
 * je nach Version so – `file.text()` würde Umlaute zerstören).
 */
export function decodeCsvBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export const normalizeText = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

/** Spalten anhand der Überschriften vorbelegen; Spalten mit Personennamen → Mitreisende. */
export function guessColumnTargets(
  headers: string[],
  mitreisende: { id: string; name: string }[]
): ColumnTarget[] {
  const used = new Set<ImportField>()
  const personByName = new Map(mitreisende.map((m) => [normalizeText(m.name), m.id]))
  return headers.map((h) => {
    const n = normalizeText(h)
    const field = IMPORT_FIELDS.find(
      (f) => !used.has(f.key) && (f.aliases as readonly string[]).includes(n)
    )
    if (field) {
      used.add(field.key)
      return { kind: 'field', field: field.key }
    }
    const personId = personByName.get(n)
    if (personId) return { kind: 'person', mitreisenderId: personId }
    return { kind: 'ignore' }
  })
}

export function encodeTarget(t: ColumnTarget): string {
  if (t.kind === 'field') return `field:${t.field}`
  if (t.kind === 'person') return `person:${t.mitreisenderId}`
  return 'ignore'
}

export function decodeTarget(v: string): ColumnTarget {
  if (v.startsWith('field:')) return { kind: 'field', field: v.slice(6) as ImportField }
  if (v.startsWith('person:')) return { kind: 'person', mitreisenderId: v.slice(7) }
  return { kind: 'ignore' }
}

/** Signatur der Kopfzeile für gespeicherte Zuordnungsprofile. */
export function headerSignature(headers: string[]): string {
  return headers.map(normalizeText).join('|')
}

// ---------------------------------------------------------------------------
// Entwurfszeilen (roh, im Vorschauschritt editierbar)
// ---------------------------------------------------------------------------

export interface DraftRow {
  /** Zeilennummer in der Quelle (Kopfzeile = 1) */
  line: number
  was: string
  hauptkategorie: string
  kategorie: string
  transport: string
  einzelgewicht: string
  standard_anzahl: string
  status: string
  details: string
  is_standard: string
  erst_abreisetag: string
  mitreisenden_typ: string
  mitreisende: string
  tags: string
  links: string
  anschaffungsdatum: string
  /** Mitreisende aus Personen-Spalten mit Markierung */
  personIds: string[]
}

export type MappedField = Exclude<keyof DraftRow, 'line' | 'personIds'>

export function toDraftRows(table: ParsedTable, targets: ColumnTarget[]): DraftRow[] {
  return table.rows.slice(0, IMPORT_MAX_ROWS).map((r, i) => {
    const d: DraftRow = {
      line: i + 2,
      was: '',
      hauptkategorie: '',
      kategorie: '',
      transport: '',
      einzelgewicht: '',
      standard_anzahl: '',
      status: '',
      details: '',
      is_standard: '',
      erst_abreisetag: '',
      mitreisenden_typ: '',
      mitreisende: '',
      tags: '',
      links: '',
      anschaffungsdatum: '',
      personIds: [],
    }
    targets.forEach((t, col) => {
      const v = (r[col] ?? '').trim()
      if (!v) return
      if (t.kind === 'field') d[t.field] = v
      else if (t.kind === 'person' && isTruthy(v)) d.personIds.push(t.mitreisenderId)
    })
    return d
  })
}

/** Welche Felder durch die Zuordnung überhaupt befüllt werden (für Teil-Updates). */
export function mappedFields(targets: ColumnTarget[]): Set<MappedField | 'personen'> {
  const out = new Set<MappedField | 'personen'>()
  for (const t of targets) {
    if (t.kind === 'field') out.add(t.field)
    if (t.kind === 'person') out.add('personen')
  }
  return out
}

const TRUTHY = new Set(['x', 'ja', 'j', '1', 'yes', 'y', 'true', 'wahr', '✓', '✔', '✗', 'ok', '+'])
export function isTruthy(v: string): boolean {
  return TRUTHY.has(normalizeText(v))
}

// ---------------------------------------------------------------------------
// Wertezuordnung (eigene Begriffe → Stammdaten)
// ---------------------------------------------------------------------------

export interface StammRef {
  id: string
  name: string
}
export interface KategorieRef {
  id: string
  titel: string
  hauptkategorie_id: string
  hauptkategorie_titel: string
}
export interface TransportRef extends StammRef {
  fahrzeugtyp?: string | null
}

/** Ziel eines Kategorie-Werts: vorhandene Kategorie oder neu (mit Hauptkategorie). */
export type KategorieChoice =
  | { kind: 'existing'; kategorieId: string }
  | { kind: 'new'; titel: string; hauptkategorie: string }
export type TransportChoice = { kind: 'existing'; id: string } | { kind: 'new'; name: string } | { kind: 'none' }

export interface ValueMaps {
  /** Schlüssel: `kategorieKey(hk, k)` */
  kategorien: Record<string, KategorieChoice>
  /** Schlüssel: normalisierter Rohwert */
  transport: Record<string, TransportChoice>
  status: Record<string, EquipmentStatus>
  mitreisendenTyp: Record<string, MitreisendenTyp>
}

export const EMPTY_VALUE_MAPS: ValueMaps = { kategorien: {}, transport: {}, status: {}, mitreisendenTyp: {} }

export const DEFAULT_HAUPTKATEGORIE = 'Import'

export function kategorieKey(hk: string, k: string): string {
  return `${normalizeText(hk)}\u0000${normalizeText(k)}`
}

/** Unterschiedliche Werte einer Spalte (Reihenfolge des ersten Auftretens). */
export function distinctValues(rows: DraftRow[], field: MappedField): string[] {
  const seen = new Map<string, string>()
  for (const r of rows) {
    const v = r[field].trim()
    if (v && !seen.has(normalizeText(v))) seen.set(normalizeText(v), v)
  }
  return [...seen.values()]
}

export function distinctKategorien(rows: DraftRow[]): { key: string; hk: string; k: string }[] {
  const seen = new Map<string, { key: string; hk: string; k: string }>()
  for (const r of rows) {
    if (!r.kategorie.trim() && !r.hauptkategorie.trim()) continue
    const key = kategorieKey(r.hauptkategorie, r.kategorie)
    if (!seen.has(key)) seen.set(key, { key, hk: r.hauptkategorie.trim(), k: r.kategorie.trim() })
  }
  return [...seen.values()]
}

const TRANSPORT_ALIASES: Record<string, string[]> = {
  wohnwagen: ['ww', 'wohnwagen', 'caravan', 'wowa'],
  wohnmobil: ['wm', 'wohnmobil', 'womo'],
  auto: ['auto', 'pkw', 'zugfahrzeug', 'kfz'],
  anhaenger: ['anhänger', 'anhaenger'],
  dachbox: ['dachbox'],
  hecktraeger: ['heckträger', 'hecktraeger', 'fahrradträger'],
}

function guessFahrzeugtyp(raw: string): string | null {
  const n = normalizeText(raw)
  for (const [typ, aliases] of Object.entries(TRANSPORT_ALIASES)) {
    if (aliases.includes(n)) return typ
  }
  return null
}

export function guessTransport(raw: string, transports: TransportRef[]): TransportChoice {
  const n = normalizeText(raw)
  if (['-', 'keins', 'kein', 'nein', 'ohne', '–'].includes(n)) return { kind: 'none' }
  const byName = transports.find((t) => normalizeText(t.name) === n)
  if (byName) return { kind: 'existing', id: byName.id }
  const typ = guessFahrzeugtyp(raw)
  if (typ) {
    const byTyp = transports.filter((t) => t.fahrzeugtyp === typ)
    if (byTyp.length === 1) return { kind: 'existing', id: byTyp[0]!.id }
  }
  return { kind: 'new', name: raw.trim() }
}

export function guessKategorie(hk: string, k: string, kategorien: KategorieRef[]): KategorieChoice {
  const nk = normalizeText(k || hk)
  const nhk = normalizeText(hk)
  const candidates = kategorien.filter((c) => normalizeText(c.titel) === nk)
  const exact = nhk ? candidates.find((c) => normalizeText(c.hauptkategorie_titel) === nhk) : undefined
  const match = exact ?? (candidates.length === 1 && (!nhk || !k) ? candidates[0] : undefined)
  if (match) return { kind: 'existing', kategorieId: match.id }
  return {
    kind: 'new',
    titel: (k || hk).trim() || 'Sonstiges',
    hauptkategorie: hk.trim() || DEFAULT_HAUPTKATEGORIE,
  }
}

export function guessStatus(raw: string): EquipmentStatus {
  const n = normalizeText(raw)
  const exact = EQUIPMENT_STATUS_VALUES.find((s) => s.toLowerCase() === n)
  if (exact) return exact
  if (/fest|install|verbaut/.test(n)) return 'Fest Installiert'
  if (/immer|bleibt/.test(n)) return 'Immer gepackt'
  if (/ausgemustert|defekt|weg|verkauft|alt/.test(n)) return 'Ausgemustert'
  return 'Normal'
}

export function guessMitreisendenTyp(raw: string): MitreisendenTyp {
  const n = normalizeText(raw)
  if (/^(alle|pro person|jede|jeder)/.test(n)) return 'alle'
  if (/ausgew|einzeln|bestimmte/.test(n)) return 'ausgewaehlte'
  return 'pauschal'
}

/** Fehlende Einträge der Wertezuordnung vorbelegen, vorhandene (z. B. aus Profil) behalten. */
export function completeValueMaps(
  rows: DraftRow[],
  current: ValueMaps,
  stamm: { kategorien: KategorieRef[]; transports: TransportRef[] }
): ValueMaps {
  const next: ValueMaps = {
    kategorien: { ...current.kategorien },
    transport: { ...current.transport },
    status: { ...current.status },
    mitreisendenTyp: { ...current.mitreisendenTyp },
  }
  const katIds = new Set(stamm.kategorien.map((k) => k.id))
  const trIds = new Set(stamm.transports.map((t) => t.id))
  for (const { key, hk, k } of distinctKategorien(rows)) {
    const c = next.kategorien[key]
    if (!c || (c.kind === 'existing' && !katIds.has(c.kategorieId))) {
      next.kategorien[key] = guessKategorie(hk, k, stamm.kategorien)
    }
  }
  for (const v of distinctValues(rows, 'transport')) {
    const key = normalizeText(v)
    const c = next.transport[key]
    if (!c || (c.kind === 'existing' && !trIds.has(c.id))) {
      next.transport[key] = guessTransport(v, stamm.transports)
    }
  }
  for (const v of distinctValues(rows, 'status')) {
    next.status[normalizeText(v)] ??= guessStatus(v)
  }
  for (const v of distinctValues(rows, 'mitreisenden_typ')) {
    next.mitreisendenTyp[normalizeText(v)] ??= guessMitreisendenTyp(v)
  }
  return next
}

// ---------------------------------------------------------------------------
// Prüfung & Dubletten
// ---------------------------------------------------------------------------

export type DuplicateMode = 'skip' | 'update' | 'create'
/** Reihenfolge der Dubletten-Optionen; Texte unter `equipment.import.duplicateMode.*`. */
export const DUPLICATE_MODES: DuplicateMode[] = ['skip', 'update', 'create']

export interface ExistingItemRef {
  id: string
  was: string
  kategorie_id: string
}

/** Kategorie-Referenz im Request: vorhanden (id) oder neu (Index in newKategorien). */
export type Ref = { id: string } | { ref: number }

export interface ResolvedItem {
  was: string
  kategorie: Ref
  transport?: Ref | null
  einzelgewicht?: number
  standard_anzahl?: number
  status?: EquipmentStatus
  details?: string
  is_standard?: boolean
  erst_abreisetag_gepackt?: boolean
  mitreisenden_typ?: MitreisendenTyp
  standard_mitreisende?: string[]
  tags?: Ref[]
  links?: string[]
  anschaffungsdatum?: string | null
}

export type PreviewState = 'new' | 'update' | 'skip' | 'error'

/** Hinweis zu einer Importzeile; den Text setzt die Oberfläche (`equipment.import.issue.*`). */
export type ImportIssueCode =
  | 'wasMissing'
  | 'wasTooLong'
  | 'kategorieMissing'
  | 'kategorieAndereHaupt'
  | 'weightInvalid'
  | 'anzahlInvalid'
  | 'dateUnknown'
  | 'mitreisendeUnknown'
  | 'noMitreisende'
  | 'tagUnknown'
  | 'invalidLinks'
  | 'duplicateInFile'
  | 'alreadyExists'

export interface ImportIssue {
  code: ImportIssueCode
  /** Betroffener Rohwert (Name, Zahl, Datum) */
  value?: string
}

export interface PreviewRow {
  line: number
  state: PreviewState
  messages: ImportIssue[]
  warnings: ImportIssue[]
  /** Bei Dublette: vorhandener Gegenstand */
  duplicateOf: ExistingItemRef | null
  /** Die Kategorie gibt es schon, aber unter dieser anderen Hauptkategorie – sie würde doppelt angelegt */
  andereHauptkategorie?: string
  /** „Hauptkategorie › Kategorie“ */
  kategorieLabel: string
  /** Kategorie wird beim Import neu angelegt */
  kategorieNeu: boolean
  item: ResolvedItem | null
}

export interface ImportPayload {
  newHauptkategorien: { titel: string }[]
  newKategorien: { titel: string; hauptkategorie: Ref }[]
  newTransportmittel: { name: string; fahrzeugtyp: string }[]
  newTags: { titel: string }[]
  create: ResolvedItem[]
  update: (ResolvedItem & { id: string })[]
  quelle: string
}

export interface ResolveContext {
  kategorien: KategorieRef[]
  hauptkategorien: StammRef[]
  transports: TransportRef[]
  tags: StammRef[]
  mitreisende: StammRef[]
  existing: ExistingItemRef[]
  /** Felder, die durch die Zuordnung befüllt werden */
  fields: Set<MappedField | 'personen'>
  createMissingTags: boolean
  duplicateMode: DuplicateMode
  /** Zeilenweise abweichende Dubletten-Behandlung */
  rowModes?: Record<number, DuplicateMode>
}

const dupKey = (was: string, kategorie: string) => `${normalizeText(was)}\u0000${kategorie}`

function splitList(v: string): string[] {
  return v
    .split(/[,;\n|]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Datum aus Excel/CSV: ISO, TT.MM.JJJJ, MM/JJJJ oder JJJJ → YYYY-MM-DD. */
export function parseImportDate(raw: string): string | null {
  const v = raw.trim()
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = v.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/)
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  }
  m = v.match(/^(\d{1,2})[./](\d{4})$/)
  if (m) return `${m[2]}-${m[1]!.padStart(2, '0')}-01`
  m = v.match(/^(\d{4})$/)
  if (m) return `${m[1]}-01-01`
  return null
}

/**
 * Entwurfszeilen + Wertezuordnung → geprüfte Vorschauzeilen und Request.
 * Fehlende Struktur (Haupt-/Kategorien, Transportmittel, Tags) wird gesammelt statt Fehler.
 */
export function resolveImport(
  rows: DraftRow[],
  maps: ValueMaps,
  ctx: ResolveContext,
  quelle: string
): { preview: PreviewRow[]; payload: ImportPayload } {
  const f = ctx.fields
  const katById = new Map(ctx.kategorien.map((k) => [k.id, k]))
  const hkByName = new Map(ctx.hauptkategorien.map((h) => [normalizeText(h.name), h.id]))
  const tagByName = new Map(ctx.tags.map((t) => [normalizeText(t.name), t.id]))
  const personByName = new Map(ctx.mitreisende.map((m) => [normalizeText(m.name), m.id]))
  const existingByKey = new Map(ctx.existing.map((e) => [dupKey(e.was, e.kategorie_id), e]))

  const payload: ImportPayload = {
    newHauptkategorien: [],
    newKategorien: [],
    newTransportmittel: [],
    newTags: [],
    create: [],
    update: [],
    quelle,
  }
  const newHk = new Map<string, number>()
  const newKat = new Map<string, number>()
  const newTr = new Map<string, number>()
  const newTag = new Map<string, number>()
  const seenInFile = new Set<string>()

  const hkRef = (titel: string): Ref => {
    const id = hkByName.get(normalizeText(titel))
    if (id) return { id }
    const n = normalizeText(titel)
    if (!newHk.has(n)) {
      newHk.set(n, payload.newHauptkategorien.length)
      payload.newHauptkategorien.push({ titel: titel.trim() })
    }
    return { ref: newHk.get(n)! }
  }

  const preview: PreviewRow[] = rows.map((r) => {
    const messages: ImportIssue[] = []
    const warnings: ImportIssue[] = []
    const was = r.was.trim()
    if (!was) messages.push({ code: 'wasMissing' })
    else if (was.length > 300) messages.push({ code: 'wasTooLong' })

    // Kategorie
    let kategorie: Ref | null = null
    let kategorieLabel = ''
    let kategorieNeu = false
    let kategorieDupKey = ''
    let andereHauptkategorie: string | undefined
    // Ohne Kategorie-Spalte: alles in eine Sammelkategorie (Import › Sonstiges)
    const noKatColumn = !f.has('kategorie') && !f.has('hauptkategorie')
    if (r.kategorie.trim() || r.hauptkategorie.trim() || noKatColumn) {
      const choice =
        maps.kategorien[kategorieKey(r.hauptkategorie, r.kategorie)] ??
        guessKategorie(r.hauptkategorie, r.kategorie, ctx.kategorien)
      if (choice.kind === 'existing' && katById.has(choice.kategorieId)) {
        const k = katById.get(choice.kategorieId)!
        kategorie = { id: k.id }
        kategorieLabel = `${k.hauptkategorie_titel} › ${k.titel}`
        kategorieDupKey = k.id
      } else if (choice.kind === 'new') {
        const key = kategorieKey(choice.hauptkategorie, choice.titel)
        if (!newKat.has(key)) {
          newKat.set(key, payload.newKategorien.length)
          payload.newKategorien.push({
            titel: choice.titel,
            hauptkategorie: hkRef(choice.hauptkategorie),
          })
        }
        kategorie = { ref: newKat.get(key)! }
        kategorieLabel = `${choice.hauptkategorie} › ${choice.titel}`
        kategorieNeu = true
        kategorieDupKey = `new:${key}`
        if (r.kategorie.trim() && r.hauptkategorie.trim()) {
          const titel = normalizeText(choice.titel)
          andereHauptkategorie = ctx.kategorien.find((k) => normalizeText(k.titel) === titel)?.hauptkategorie_titel
          if (andereHauptkategorie) warnings.push({ code: 'kategorieAndereHaupt', value: andereHauptkategorie })
        }
      }
    }
    if (!kategorie) messages.push({ code: 'kategorieMissing' })

    const item: ResolvedItem = { was, kategorie: kategorie ?? { id: '' } }

    if (f.has('transport')) {
      const raw = r.transport.trim()
      if (!raw) item.transport = null
      else {
        const c = maps.transport[normalizeText(raw)] ?? guessTransport(raw, ctx.transports)
        if (c.kind === 'existing') item.transport = { id: c.id }
        else if (c.kind === 'none') item.transport = null
        else {
          const n = normalizeText(c.name)
          if (!newTr.has(n)) {
            newTr.set(n, payload.newTransportmittel.length)
            payload.newTransportmittel.push({
              name: c.name,
              fahrzeugtyp: guessFahrzeugtyp(c.name) ?? 'auto',
            })
          }
          item.transport = { ref: newTr.get(n)! }
        }
      }
    }

    if (f.has('einzelgewicht') && r.einzelgewicht.trim()) {
      const raw = r.einzelgewicht.trim()
      const n = parseWeightInput(raw.replace(/\s*kg$/i, ''))
      if (n == null || n < 0 || n > 100_000) messages.push({ code: 'weightInvalid', value: raw })
      else item.einzelgewicht = n
    }
    if (f.has('standard_anzahl') && r.standard_anzahl.trim()) {
      const raw = r.standard_anzahl.trim()
      const n = Number(raw.replace(',', '.'))
      if (!Number.isInteger(n) || n < 0 || n > 100_000) messages.push({ code: 'anzahlInvalid', value: raw })
      else item.standard_anzahl = n
    }
    if (f.has('status')) {
      const raw = r.status.trim()
      item.status = raw ? (maps.status[normalizeText(raw)] ?? guessStatus(raw)) : 'Normal'
    }
    if (f.has('details')) item.details = r.details.trim().slice(0, 5000)
    if (f.has('is_standard')) item.is_standard = isTruthy(r.is_standard)
    if (f.has('erst_abreisetag')) item.erst_abreisetag_gepackt = isTruthy(r.erst_abreisetag)

    // Mitreisende: Personen-Spalten + Namensliste
    if (f.has('personen') || f.has('mitreisende') || f.has('mitreisenden_typ')) {
      const ids = new Set(r.personIds)
      for (const name of splitList(r.mitreisende)) {
        const id = personByName.get(normalizeText(name))
        if (id) ids.add(id)
        else warnings.push({ code: 'mitreisendeUnknown', value: name })
      }
      const typRaw = r.mitreisenden_typ.trim()
      let typ: MitreisendenTyp = typRaw
        ? (maps.mitreisendenTyp[normalizeText(typRaw)] ?? guessMitreisendenTyp(typRaw))
        : ids.size > 0
          ? 'ausgewaehlte'
          : 'pauschal'
      if (typ === 'ausgewaehlte' && ids.size === 0) {
        warnings.push({ code: 'noMitreisende' })
        typ = 'pauschal'
      }
      item.mitreisenden_typ = typ
      item.standard_mitreisende = typ === 'pauschal' ? [] : [...ids]
    }

    if (f.has('tags')) {
      const refs: Ref[] = []
      for (const name of splitList(r.tags)) {
        const n = normalizeText(name)
        const id = tagByName.get(n)
        if (id) refs.push({ id })
        else if (ctx.createMissingTags) {
          if (!newTag.has(n)) {
            newTag.set(n, payload.newTags.length)
            payload.newTags.push({ titel: name })
          }
          refs.push({ ref: newTag.get(n)! })
        } else warnings.push({ code: 'tagUnknown', value: name })
      }
      item.tags = refs
    }
    if (f.has('links')) {
      const links = splitList(r.links.replace(/\s+/g, ','))
      const valid = links.filter((l) => /^https?:\/\/\S+$/i.test(l))
      if (valid.length < links.length) warnings.push({ code: 'invalidLinks' })
      item.links = valid.slice(0, 20)
    }
    if (f.has('anschaffungsdatum')) {
      const raw = r.anschaffungsdatum.trim()
      if (!raw) item.anschaffungsdatum = null
      else {
        const d = parseImportDate(raw)
        if (!d) messages.push({ code: 'dateUnknown', value: raw })
        else item.anschaffungsdatum = d
      }
    }

    if (messages.length > 0) {
      return { line: r.line, state: 'error', messages, warnings, duplicateOf: null, kategorieLabel, kategorieNeu, andereHauptkategorie, item: null }
    }

    // Dubletten: gleicher Name + Kategorie (vorhanden oder doppelt in der Datei)
    const key = dupKey(was, kategorieDupKey)
    if (seenInFile.has(key)) {
      return {
        line: r.line,
        state: 'skip',
        messages: [{ code: 'duplicateInFile' }],
        warnings,
        duplicateOf: null,
        kategorieLabel,
        kategorieNeu,
        andereHauptkategorie,
        item: null,
      }
    }
    seenInFile.add(key)
    const dup = existingByKey.get(key) ?? null
    if (dup) {
      const mode = ctx.rowModes?.[r.line] ?? ctx.duplicateMode
      if (mode === 'skip') {
        return { line: r.line, state: 'skip', messages: [{ code: 'alreadyExists' }], warnings, duplicateOf: dup, kategorieLabel, kategorieNeu, andereHauptkategorie, item }
      }
      if (mode === 'update') {
        payload.update.push({ ...item, id: dup.id })
        return { line: r.line, state: 'update', messages: [], warnings, duplicateOf: dup, kategorieLabel, kategorieNeu, andereHauptkategorie, item }
      }
    }
    payload.create.push(item)
    return { line: r.line, state: 'new', messages: [], warnings, duplicateOf: dup, kategorieLabel, kategorieNeu, andereHauptkategorie, item }
  })

  return { preview, payload }
}

/** Antwort von POST /api/equipment-items/import */
export interface ImportResult {
  importId: string
  created: number
  updated: number
  newHauptkategorien: number
  newKategorien: number
  newTransportmittel: number
  newTags: number
}

/** Eintrag der Importliste (GET /api/equipment-items/import) */
export interface ImportLogEntry {
  id: string
  quelle: string | null
  anzahl_neu: number
  anzahl_aktualisiert: number
  created_at: string
  rueckgaengig_am: string | null
}

export interface UndoResult {
  deleted: number
  /** Neu angelegte Gegenstände, die inzwischen auf einer Packliste stehen (bleiben erhalten) */
  keptInUse: number
  restored: number
}

// ---------------------------------------------------------------------------
// Vorlage (Weg B)
// ---------------------------------------------------------------------------

/** Kennung im versteckten Blatt – Re-Import ohne Zuordnungsschritt. */
export const TEMPLATE_MARKER = 'campcheck-ausruestung-vorlage:v1'
export const TEMPLATE_SHEET = 'Ausrüstung'

/** Feste Spalten der Vorlage (Mitreisende werden dahinter als eigene Spalten eingefügt). */
export const TEMPLATE_COLUMNS: { field: ImportField; header: string; width: number }[] = [
  { field: 'was', header: 'Gegenstand', width: 32 },
  { field: 'hauptkategorie', header: 'Hauptkategorie', width: 20 },
  { field: 'kategorie', header: 'Kategorie', width: 22 },
  { field: 'transport', header: 'Transportmittel', width: 18 },
  { field: 'einzelgewicht', header: 'Gewicht (kg)', width: 12 },
  { field: 'standard_anzahl', header: 'Anzahl', width: 9 },
  { field: 'status', header: 'Status', width: 16 },
  { field: 'details', header: 'Details', width: 30 },
  { field: 'is_standard', header: 'Immer dabei', width: 12 },
  { field: 'erst_abreisetag', header: 'Erst am Abreisetag', width: 12 },
  { field: 'mitreisenden_typ', header: 'Mitreisenden-Typ', width: 16 },
  { field: 'tags', header: 'Tags', width: 22 },
  { field: 'links', header: 'Links', width: 28 },
  { field: 'anschaffungsdatum', header: 'Anschaffungsdatum', width: 16 },
]

/** Position, ab der die Personen-Spalten stehen (nach „Mitreisenden-Typ“). */
export const TEMPLATE_PERSON_INSERT_AT =
  TEMPLATE_COLUMNS.findIndex((c) => c.field === 'mitreisenden_typ') + 1

/** Spaltenziele einer Vorlage: Kopfzeilen 1:1 (Personen per Name). */
export function templateTargets(
  headers: string[],
  mitreisende: { id: string; name: string }[]
): ColumnTarget[] {
  return guessColumnTargets(headers, mitreisende)
}

/** Vorschauzeile → Werte für eine Vorlagenzeile (für „In Vorlage übernehmen“). */
export interface TemplateRowValues {
  values: Partial<Record<ImportField, string | number>>
  personIds: string[]
}

export function draftToTemplateRow(
  r: DraftRow,
  maps: ValueMaps,
  stamm: { kategorien: KategorieRef[]; transports: TransportRef[] }
): TemplateRowValues {
  const values: TemplateRowValues['values'] = {
    was: r.was,
    einzelgewicht: r.einzelgewicht,
    standard_anzahl: r.standard_anzahl,
    details: r.details,
    is_standard: r.is_standard ? (isTruthy(r.is_standard) ? 'ja' : '') : '',
    erst_abreisetag: r.erst_abreisetag ? (isTruthy(r.erst_abreisetag) ? 'ja' : '') : '',
    tags: r.tags,
    links: r.links,
    anschaffungsdatum: r.anschaffungsdatum,
  }
  if (r.kategorie || r.hauptkategorie) {
    const c = maps.kategorien[kategorieKey(r.hauptkategorie, r.kategorie)]
    const existing = c?.kind === 'existing' ? stamm.kategorien.find((k) => k.id === c.kategorieId) : undefined
    if (existing) {
      values.hauptkategorie = existing.hauptkategorie_titel
      values.kategorie = existing.titel
    } else if (c?.kind === 'new') {
      values.hauptkategorie = c.hauptkategorie
      values.kategorie = c.titel
    } else {
      values.hauptkategorie = r.hauptkategorie
      values.kategorie = r.kategorie
    }
  }
  if (r.transport) {
    const c = maps.transport[normalizeText(r.transport)]
    values.transport =
      c?.kind === 'existing'
        ? (stamm.transports.find((t) => t.id === c.id)?.name ?? r.transport)
        : c?.kind === 'none'
          ? ''
          : r.transport
  }
  if (r.status) values.status = maps.status[normalizeText(r.status)] ?? guessStatus(r.status)
  if (r.mitreisenden_typ) {
    const t = maps.mitreisendenTyp[normalizeText(r.mitreisenden_typ)] ?? guessMitreisendenTyp(r.mitreisenden_typ)
    values.mitreisenden_typ = MITREISENDEN_TYP_LABELS[t]
  } else if (r.personIds.length > 0) {
    values.mitreisenden_typ = MITREISENDEN_TYP_LABELS.ausgewaehlte
  }
  return { values, personIds: r.personIds }
}
