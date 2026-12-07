/**
 * Gemeinsames Druckmodell (#325) für Packliste und Checklisten.
 * Builder liefern ein `PrintDocument`, `PrintDocumentView` rendert es druckfreundlich.
 */

export interface PrintPerson {
  name: string
  done: boolean
}

export interface PrintEntry {
  text: string
  anzahl: number
  done: boolean
  note: string | null
  /** Zugeordnete Personen (leer bei pauschalen Einträgen bzw. in der Personen-Gruppierung) */
  personen: PrintPerson[]
  /** Nur zur Info (z. B. fest installiert): Aufzählungspunkt statt Checkbox, zählt nicht mit */
  info?: boolean
}

export interface PrintBlock {
  title: string | null
  entries: PrintEntry[]
}

export interface PrintSection {
  title: string
  blocks: PrintBlock[]
}

export interface PrintDocument {
  title: string
  subtitle: string | null
  /** Art des Dokuments – bestimmt den Fortschrittstext („gepackt“ / „erledigt“) */
  kind: 'packliste' | 'checkliste'
  total: number
  done: number
  sections: PrintSection[]
}

export interface PrintLayout {
  columns: 1 | 2
  /** Leerzeilen zum Ergänzen am Ende jedes Abschnitts */
  blankLines: number
  /** Größere Schrift (z. B. Kinder-Liste) */
  large: boolean
  /** Bei Personen-Einträgen eine Checkbox pro Person statt Namensliste */
  personCheckboxes: boolean
}

export const DEFAULT_PRINT_LAYOUT: PrintLayout = {
  columns: 2,
  blankLines: 0,
  large: false,
  personCheckboxes: false,
}

/** Hilfsstruktur: Abschnitte/Blöcke in Einfügereihenfolge sammeln. */
export class PrintSectionCollector {
  private sections = new Map<string, Map<string, PrintBlock>>()
  private order: string[] = []

  add(section: string, block: string | null, entry: PrintEntry): void {
    let blocks = this.sections.get(section)
    if (!blocks) {
      blocks = new Map()
      this.sections.set(section, blocks)
      this.order.push(section)
    }
    const key = block ?? ''
    let b = blocks.get(key)
    if (!b) {
      b = { title: block, entries: [] }
      blocks.set(key, b)
    }
    b.entries.push(entry)
  }

  /** `sortSections` optional, sonst Einfügereihenfolge. */
  toSections(sortSections?: (a: string, b: string) => number): PrintSection[] {
    const titles = sortSections ? [...this.order].sort(sortSections) : this.order
    return titles.map((title) => ({
      title,
      blocks: [...this.sections.get(title)!.values()],
    }))
  }
}
