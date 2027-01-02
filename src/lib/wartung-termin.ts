/** Rechenhilfen der Wartungsseite: nächster Termin als Vorschau, „Später erinnern“, Termine im Urlaub. */
import { addCalendarDays, differenceCalendarDays, normalizeCalendarDate } from '@/lib/app-timezone'
import { isSnoozeAllowedForItem, maxSnoozeUntilYmd } from '@/lib/attention-snooze'
import type { Vacation } from '@/lib/db/types'
import type { Faelligkeit } from '@/lib/db/wartung'
import {
  addCalendarMonths,
  computePersistedFaelligkeitFields,
  type FaelligkeitIntervallEinheit,
  type FaelligkeitPersistInput,
} from '@/lib/faelligkeit-status'

/** Termin, wie ihn der Server beim Speichern berechnet */
export function naechsterTermin(eingabe: FaelligkeitPersistInput): string | null {
  return computePersistedFaelligkeitFields(eingabe).naechste_faelligkeit
}

/** Aus „nächstes Mal am …“ zurückgerechnet, wann es zuletzt dran gewesen wäre */
export function letzteAusNaechstem(naechster: string, einheit: FaelligkeitIntervallEinheit, wert: number): string {
  if (einheit === 'tage') return addCalendarDays(naechster, -wert)
  return addCalendarMonths(naechster, einheit === 'jahre' ? -wert * 12 : -wert)
}

/** Urlaub, in den der Termin fällt. `vorher`: Man kann ihn noch vor der Abfahrt erledigen. */
export function urlaubAmTermin(
  terminYmd: string | null | undefined,
  urlaube: readonly Pick<Vacation, 'startdatum' | 'abfahrtdatum' | 'enddatum'>[],
  heute: string
): { abfahrt: string; vorher: boolean } | null {
  if (!terminYmd) return null
  const termin = normalizeCalendarDate(terminYmd)
  if (termin < heute) return null
  for (const u of urlaube) {
    const abfahrt = normalizeCalendarDate(u.abfahrtdatum || u.startdatum)
    if (abfahrt <= termin && termin <= normalizeCalendarDate(u.enddatum)) return { abfahrt, vorher: abfahrt > heute }
  }
  return null
}

export type SpaeterArt = 'nach_urlaub' | 'eine_woche' | 'woche_vorher'

/** Ein Urlaub zählt für „Nach dem Urlaub“, wenn er läuft oder in den nächsten Wochen beginnt. */
const URLAUB_BALD_TAGE = 42

/**
 * Möglichkeiten für „Später erinnern“, `null` wenn es dafür zu früh oder zu spät ist. Wichtige Termine lassen
 * sich nur bis drei Wochen vorher zurückstellen (gleiche Regel wie auf „Heute“).
 */
export function spaeterMoeglichkeiten(
  termin: Pick<Faelligkeit, 'naechste_faelligkeit' | 'sicherheitsrelevant' | 'warnung_tage_vorher'>,
  urlaube: readonly Pick<Vacation, 'startdatum' | 'abfahrtdatum' | 'enddatum'>[],
  heute: string
): { bis: string; optionen: { art: SpaeterArt; datum: string }[] } | null {
  const faellig = termin.naechste_faelligkeit ? normalizeCalendarDate(termin.naechste_faelligkeit) : null
  if (!faellig) return null
  // Vor der ersten Erinnerung gibt es nichts zu verschieben
  if (differenceCalendarDays(faellig, heute) > termin.warnung_tage_vorher) return null
  const regel = { todayYmd: heute, dueYmd: faellig, sicherheitsrelevant: termin.sicherheitsrelevant }
  const bis = isSnoozeAllowedForItem(regel) ? maxSnoozeUntilYmd(regel) : null
  if (!bis) return null

  const urlaub = [...urlaube]
    .sort((a, b) => a.startdatum.localeCompare(b.startdatum))
    .find(
      (u) =>
        normalizeCalendarDate(u.enddatum) >= heute &&
        differenceCalendarDays(normalizeCalendarDate(u.abfahrtdatum || u.startdatum), heute) <= URLAUB_BALD_TAGE
    )
  const kandidaten: { art: SpaeterArt; datum: string }[] = [
    ...(urlaub ? [{ art: 'nach_urlaub' as const, datum: addCalendarDays(normalizeCalendarDate(urlaub.enddatum), 1) }] : []),
    { art: 'eine_woche', datum: addCalendarDays(heute, 7) },
    { art: 'woche_vorher', datum: addCalendarDays(faellig, -7) },
  ]
  const gesehen = new Set<string>()
  const optionen = kandidaten.filter(({ datum }) => {
    if (datum <= heute || datum > bis || gesehen.has(datum)) return false
    gesehen.add(datum)
    return true
  })
  return { bis, optionen }
}
