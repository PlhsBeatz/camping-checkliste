/**
 * Aufbereitung der Urlaubsliste: nächster/laufender Urlaub, weitere geplante, vergangene je Jahr.
 * Rechnet nur mit Kalendertagen (YYYY-MM-DD); Texte entstehen in den Komponenten.
 */
import { differenceCalendarDays } from '@/lib/app-timezone'
import type { UrlaubCampingplatz, Vacation } from '@/lib/db/types'
import { stayNights } from '@/lib/stay-format'
import { getDepartureDate } from '@/lib/trip-readiness'

export type UrlaubsJahr = {
  jahr: number
  /** Neueste zuerst */
  urlaube: Vacation[]
  naechte: number
}

export type UrlaubsGliederung = {
  /** Laufender, sonst nächster Urlaub */
  naechster: Vacation | null
  /** Alle weiteren laufenden/geplanten, nächster zuerst */
  danach: Vacation[]
  /** Vergangene je Jahr des Reisebeginns, neuestes Jahr zuerst */
  jahre: UrlaubsJahr[]
  anzahl: { laufend: number; geplant: number; vergangen: number }
}

const start = (v: Vacation) => v.startdatum.slice(0, 10)
const ende = (v: Vacation) => v.enddatum.slice(0, 10)

/** Unterwegs ab dem Abfahrtstag bis einschließlich letztem Tag */
export function istLaufend(v: Vacation, today: string): boolean {
  return getDepartureDate(v) <= today && ende(v) >= today
}

export function gliedereUrlaube(vacations: Vacation[], today: string): UrlaubsGliederung {
  const kommend = vacations
    .filter((v) => ende(v) >= today)
    .sort((a, b) => getDepartureDate(a).localeCompare(getDepartureDate(b)))
  const vergangen = vacations
    .filter((v) => ende(v) < today)
    .sort((a, b) => start(b).localeCompare(start(a)))

  const jahre: UrlaubsJahr[] = []
  for (const v of vergangen) {
    const jahr = Number(start(v).slice(0, 4))
    let eintrag = jahre.at(-1)
    if (eintrag?.jahr !== jahr) {
      eintrag = { jahr, urlaube: [], naechte: 0 }
      jahre.push(eintrag)
    }
    eintrag.urlaube.push(v)
    eintrag.naechte += stayNights(start(v), ende(v))
  }

  const laufend = kommend.filter((v) => istLaufend(v, today)).length
  return {
    naechster: kommend[0] ?? null,
    danach: kommend.slice(1),
    jahre,
    anzahl: { laufend, geplant: kommend.length - laufend, vergangen: vergangen.length },
  }
}

/** Tage bis zur Abfahrt (0 = heute oder bereits unterwegs) */
export function tageBisAbfahrt(v: Vacation, today: string): number {
  return Math.max(0, differenceCalendarDays(getDepartureDate(v), today))
}

/** „Tag 4 von 9“; `null` bei Anreise vor dem ersten Urlaubstag */
export function reisetag(v: Vacation, today: string): { tag: number; gesamt: number } | null {
  const tag = differenceCalendarDays(today, start(v)) + 1
  const gesamt = differenceCalendarDays(ende(v), start(v)) + 1
  return tag >= 1 && tag <= gesamt ? { tag, gesamt } : null
}

/** Lage eines Urlaubs im Jahresstreifen in Prozent; über Silvester wird am Jahresende gekappt. */
export function lageImJahr(v: Vacation): { links: number; breite: number } {
  const jahr = start(v).slice(0, 4)
  const tage = differenceCalendarDays(`${jahr}-12-31`, `${jahr}-01-01`) + 1
  const von = differenceCalendarDays(start(v), `${jahr}-01-01`)
  const bis = Math.min(tage, differenceCalendarDays(ende(v), `${jahr}-01-01`) + 1)
  return { links: (von / tage) * 100, breite: ((bis - von) / tage) * 100 }
}

/** Reihenfolge, in der ein Status Aufmerksamkeit braucht (wie `STATUS_NACH_RANG` in `db/campingplaetze.ts`) */
const DRINGLICHKEIT: (string | null)[] = ['storniert', null, 'angefragt', 'gebucht', 'bezahlt']

/** Buchungsstatus des ganzen Urlaubs: der dringlichste seiner Plätze (`null` = Buchung fehlt) */
export function buchungsstatusGesamt(plaetze: Pick<UrlaubCampingplatz, 'buchungsstatus'>[]): string | null {
  const vorhanden = new Set(plaetze.map((p) => p.buchungsstatus))
  return DRINGLICHKEIT.find((s) => vorhanden.has(s)) ?? null
}

/** Platz, auf dem man heute steht (am Wechseltag der neue) */
export function platzHeute(plaetze: UrlaubCampingplatz[], today: string): UrlaubCampingplatz | null {
  return (
    plaetze
      .filter((p) => p.aufenthalt_von && p.aufenthalt_von <= today && (p.aufenthalt_bis ?? p.aufenthalt_von) >= today)
      .sort((a, b) => b.aufenthalt_von!.localeCompare(a.aufenthalt_von!))[0] ?? null
  )
}
