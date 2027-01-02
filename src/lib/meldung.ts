/**
 * Bestätigung „hat geklappt“ – grün, unten, eine zur Zeit (`ErfolgsMeldung` im Layout).
 * Fehler, Warnungen und Hinweise laufen über `toast` aus `sonner` und stehen oben.
 * Regeln: docs/DESIGN.md, Abschnitt „Meldungen“.
 */

export type ErfolgsSymbol = 'haken' | 'geloescht' | 'wolke'

export interface Erfolg {
  /** Jede Meldung zählt neu, auch bei gleichem Text: Restzeit und Balken beginnen von vorn */
  id: number
  text: string
  detail?: string
  symbol: ErfolgsSymbol
  onUndo?: () => void
}

export interface ErfolgsOptionen {
  detail?: string
  symbol?: ErfolgsSymbol
  onUndo?: () => void
}

let aktuell: Erfolg | null = null
let naechsteId = 1
const hoerer = new Set<() => void>()

function setze(neu: Erfolg | null): void {
  if (neu === aktuell) return
  aktuell = neu
  hoerer.forEach((h) => h())
}

/** Ersetzt eine noch sichtbare Bestätigung. Übersteht Seitenwechsel und geschlossene Dialoge. */
export function meldeErfolg(text: string, { detail, symbol = 'haken', onUndo }: ErfolgsOptionen = {}): void {
  setze({ id: naechsteId++, text, detail, symbol, onUndo })
}

/** Nur die genannte Meldung schließen – eine inzwischen neuere bleibt stehen */
export function schliesseErfolg(id?: number): void {
  if (id === undefined || aktuell?.id === id) setze(null)
}

/** Die Seite, auf der „Rückgängig“ gilt, ist verlassen: Die Bestätigung bleibt, der Knopf geht. */
export function entferneRueckgaengig(): void {
  if (aktuell?.onUndo) setze({ ...aktuell, onUndo: undefined })
}

export function leseErfolg(): Erfolg | null {
  return aktuell
}

export function beobachteErfolg(h: () => void): () => void {
  hoerer.add(h)
  return () => hoerer.delete(h)
}

/** Lange Namen kürzen, damit die Meldung höchstens zwei, drei Zeilen braucht */
export function kuerzeFuerMeldung(text: string, maxLen = 72): string {
  const t = text.trim()
  return t.length <= maxLen ? t : `${t.slice(0, maxLen)}…`
}
