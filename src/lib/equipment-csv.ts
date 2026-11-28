/**
 * CSV-Import der Ausrüstung (#257) – reine Funktionen (Parser, Spaltenzuordnung, Prüfung).
 * Läuft im Browser; der Server bekommt nur fertige, geprüfte Zeilen.
 */
import { parseWeightInput } from '@/lib/utils'

export const CSV_IMPORT_MAX_ROWS = 500

export const EQUIPMENT_CSV_FIELDS = [
  { key: 'was', label: 'Gegenstand', required: true },
  { key: 'kategorie', label: 'Kategorie', required: false },
  { key: 'einzelgewicht', label: 'Gewicht (kg)', required: false },
  { key: 'standard_anzahl', label: 'Anzahl', required: false },
  { key: 'details', label: 'Details', required: false },
  { key: 'status', label: 'Status', required: false },
] as const

export type EquipmentCsvField = (typeof EQUIPMENT_CSV_FIELDS)[number]['key']

/** Feld → Spaltenindex (oder null = nicht zugeordnet) */
export type EquipmentCsvMapping = Record<EquipmentCsvField, number | null>

export const EQUIPMENT_STATUS_VALUES = [
  'Normal',
  'Immer gepackt',
  'Fest Installiert',
  'Ausgemustert',
] as const

export interface ParsedCsv {
  headers: string[]
  rows: string[][]
  delimiter: string
}

/** Trennzeichen anhand der ersten Zeile raten (Excel DE: `;`). */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const counts = [';', ',', '\t'].map((d) => ({
    d,
    n: firstLine.split(d).length - 1,
  }))
  counts.sort((a, b) => b.n - a.n)
  return counts[0]!.n > 0 ? counts[0]!.d : ';'
}

/** RFC-4180-naher Parser: Anführungszeichen, `""`-Escapes, Zeilenumbrüche in Feldern, BOM. */
export function parseCsv(input: string, delimiter = detectDelimiter(input)): ParsedCsv {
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

  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ''))
  const [headerRow, ...rows] = nonEmpty
  return {
    headers: (headerRow ?? []).map((h) => h.trim()),
    rows,
    delimiter,
  }
}

const HEADER_ALIASES: Record<EquipmentCsvField, string[]> = {
  was: ['was', 'gegenstand', 'name', 'bezeichnung', 'artikel', 'item'],
  kategorie: ['kategorie', 'category', 'gruppe', 'unterkategorie'],
  einzelgewicht: ['gewicht', 'einzelgewicht', 'gewicht (kg)', 'gewicht kg', 'kg', 'weight'],
  standard_anzahl: ['anzahl', 'menge', 'standard_anzahl', 'standard-anzahl', 'stück', 'stk', 'qty'],
  details: ['details', 'beschreibung', 'notiz', 'notizen', 'bemerkung', 'kommentar'],
  status: ['status'],
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Spalten anhand üblicher Überschriften vorbelegen. */
export function guessMapping(headers: string[]): EquipmentCsvMapping {
  const normalized = headers.map(normalizeHeader)
  const used = new Set<number>()
  const mapping = {} as EquipmentCsvMapping
  for (const { key } of EQUIPMENT_CSV_FIELDS) {
    const idx = normalized.findIndex((h, i) => !used.has(i) && HEADER_ALIASES[key].includes(h))
    mapping[key] = idx >= 0 ? idx : null
    if (idx >= 0) used.add(idx)
  }
  return mapping
}

export interface CsvCategoryRef {
  id: string
  titel: string
}

export interface EquipmentImportRow {
  was: string
  kategorie_id: string
  einzelgewicht?: number
  standard_anzahl?: number
  details?: string
  status?: string
}

export type PreviewRowState = 'ok' | 'error' | 'duplicate'

export interface EquipmentImportPreviewRow {
  /** 1-basierte Zeilennummer in der Datei (inkl. Kopfzeile) */
  line: number
  state: PreviewRowState
  messages: string[]
  kategorieTitel: string | null
  row: EquipmentImportRow | null
}

function cell(row: string[], idx: number | null): string {
  return idx == null ? '' : (row[idx] ?? '').trim()
}

const dupKey = (was: string, kategorieId: string) =>
  `${was.trim().toLowerCase()}\u0000${kategorieId}`

/**
 * Zeilen prüfen und in Import-Zeilen umwandeln.
 * Kategorie per Name (ohne Groß/Klein), sonst `fallbackKategorieId`.
 * Bereits vorhandene Gegenstände (gleicher Name + Kategorie) und Dubletten in der Datei
 * werden als `duplicate` markiert.
 */
export function buildImportPreview(
  csv: ParsedCsv,
  mapping: EquipmentCsvMapping,
  categories: CsvCategoryRef[],
  existing: { was: string; kategorie_id: string }[],
  fallbackKategorieId: string | null
): EquipmentImportPreviewRow[] {
  const byTitle = new Map(categories.map((c) => [c.titel.trim().toLowerCase(), c]))
  const byId = new Map(categories.map((c) => [c.id, c]))
  const seen = new Set(existing.map((e) => dupKey(e.was, e.kategorie_id)))

  return csv.rows.map((raw, i) => {
    const messages: string[] = []
    const line = i + 2
    const was = cell(raw, mapping.was)
    if (!was) messages.push('Gegenstand fehlt')
    else if (was.length > 300) messages.push('Gegenstand zu lang (max. 300 Zeichen)')

    const katName = cell(raw, mapping.kategorie)
    let kategorie: CsvCategoryRef | undefined
    if (katName) {
      kategorie = byTitle.get(katName.toLowerCase())
      if (!kategorie) messages.push(`Kategorie „${katName}“ unbekannt`)
    } else if (fallbackKategorieId) {
      kategorie = byId.get(fallbackKategorieId)
    }
    if (!katName && !kategorie) messages.push('Kategorie fehlt')

    const row: EquipmentImportRow = { was, kategorie_id: kategorie?.id ?? '' }

    const gewicht = cell(raw, mapping.einzelgewicht)
    if (gewicht) {
      const n = parseWeightInput(gewicht.replace(/\s*kg$/i, ''))
      if (n == null || n < 0 || n > 100_000) messages.push(`Gewicht „${gewicht}“ ungültig`)
      else row.einzelgewicht = n
    }

    const anzahl = cell(raw, mapping.standard_anzahl)
    if (anzahl) {
      const n = Number(anzahl.replace(',', '.'))
      if (!Number.isFinite(n) || n < 0 || n > 100_000) messages.push(`Anzahl „${anzahl}“ ungültig`)
      else row.standard_anzahl = n
    }

    const details = cell(raw, mapping.details)
    if (details) row.details = details.slice(0, 5000)

    const status = cell(raw, mapping.status)
    if (status) {
      const match = EQUIPMENT_STATUS_VALUES.find((s) => s.toLowerCase() === status.toLowerCase())
      if (!match) messages.push(`Status „${status}“ unbekannt`)
      else row.status = match
    }

    if (messages.length > 0) {
      return { line, state: 'error', messages, kategorieTitel: kategorie?.titel ?? null, row: null }
    }
    const key = dupKey(row.was, row.kategorie_id)
    if (seen.has(key)) {
      return {
        line,
        state: 'duplicate',
        messages: ['Bereits vorhanden – wird übersprungen'],
        kategorieTitel: kategorie!.titel,
        row,
      }
    }
    seen.add(key)
    return { line, state: 'ok', messages: [], kategorieTitel: kategorie!.titel, row }
  })
}
