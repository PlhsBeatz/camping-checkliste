/** Checkliste (Tools) → Druckdokument (#325), gleiche Darstellung wie die Packliste. */
import type { ChecklisteMitStruktur } from '@/lib/db/types'
import {
  DEFAULT_PRINT_LAYOUT,
  type PrintDocument,
  type PrintLayout,
} from '@/lib/print-document'
import type { PrintPreset } from '@/lib/packliste-print'
import { compareText } from '@/lib/i18n/format'

export interface ChecklistePrintOptions extends PrintLayout {
  onlyOpen: boolean
}

export const DEFAULT_CHECKLISTE_PRINT_OPTIONS: ChecklistePrintOptions = {
  ...DEFAULT_PRINT_LAYOUT,
  columns: 1,
  onlyOpen: false,
}

export const BUILTIN_CHECKLISTE_PRESETS: PrintPreset<ChecklistePrintOptions>[] = [
  { id: 'standard', name: 'Standard', options: {}, builtin: true },
  { id: 'abhaken', name: 'Zum Abhaken', options: { onlyOpen: true, blankLines: 3 }, builtin: true },
]

export function buildChecklistePrint(
  list: ChecklisteMitStruktur,
  options: ChecklistePrintOptions
): PrintDocument {
  const kategorien = [...list.kategorien].sort(
    (a, b) => a.reihenfolge - b.reihenfolge || compareText(a.titel, b.titel)
  )
  let total = 0
  let done = 0
  const sections = kategorien
    .map((k) => {
      const eintraege = [...k.eintraege].sort((a, b) => a.reihenfolge - b.reihenfolge)
      total += eintraege.length
      done += eintraege.filter((e) => e.erledigt).length
      const entries = eintraege
        .filter((e) => !options.onlyOpen || !e.erledigt)
        .map((e) => ({ text: e.text, anzahl: 1, done: e.erledigt, note: null, personen: [] }))
      return { title: k.titel, blocks: entries.length > 0 ? [{ title: null, entries }] : [] }
    })
    .filter((s) => s.blocks.length > 0)

  return { title: list.titel, subtitle: null, doneLabel: 'erledigt', total, done, sections }
}
