import { differenceInCalendarDays } from 'date-fns'

export type EtappenStation = { key: string; startDatum: string; endDatum: string }

export type Abschnitt =
  | { typ: 'station'; key: string; nr: number; naechte: number }
  | { typ: 'luecke'; vorKey: string; naechte: number }

export type StationsHinweis = { art: 'luecke'; naechte: number } | { art: 'ueberlappung' }

export type Etappen = {
  /** Reihenfolge des Nächte-Balkens; Stationen ohne Datum fehlen hier */
  abschnitte: Abschnitt[]
  /** Hinweis vor der Station mit diesem Schlüssel */
  hinweise: Map<string, StationsHinweis>
  start: string
  ende: string
  /** Nächte vom ersten bis zum letzten Tag, Lücken eingerechnet */
  naechte: number
}

export function naechteZwischen(start: string, ende: string): number {
  if (!start || !ende) return 0
  return Math.max(0, differenceInCalendarDays(new Date(ende), new Date(start)))
}

/**
 * Aufteilung eines Urlaubs auf seine Stationen. Erwartet nach Startdatum sortierte Stationen;
 * die Nummern zählen alle, auch solche ohne Datum.
 */
export function berechneEtappen(stationen: readonly EtappenStation[]): Etappen {
  const abschnitte: Abschnitt[] = []
  const hinweise = new Map<string, StationsHinweis>()
  let start = ''
  let ende = ''
  stationen.forEach((s, i) => {
    if (!s.startDatum || !s.endDatum) return
    if (!start) start = s.startDatum
    if (ende && s.startDatum > ende) {
      const naechte = naechteZwischen(ende, s.startDatum)
      hinweise.set(s.key, { art: 'luecke', naechte })
      abschnitte.push({ typ: 'luecke', vorKey: s.key, naechte })
    } else if (ende && s.startDatum < ende) {
      hinweise.set(s.key, { art: 'ueberlappung' })
    }
    if (s.endDatum > ende) ende = s.endDatum
    abschnitte.push({ typ: 'station', key: s.key, nr: i + 1, naechte: naechteZwischen(s.startDatum, s.endDatum) })
  })
  return { abschnitte, hinweise, start, ende, naechte: naechteZwischen(start, ende) }
}
