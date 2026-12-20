/**
 * Format-Helfer für Datum, Zahl, Währung und Sortierung (#350) – client- und servertauglich.
 *
 * Kein `'de-DE'`, kein `toLocale…String` und kein `date-fns/locale` mehr direkt im Code:
 * alles läuft hierüber, damit mit der zweiten Sprache nur diese Datei die Sprache wechselt.
 * Ohne `locale`-Argument gilt die Sprache der Seite (`<html lang>`), auf dem Server der Standard.
 */

import { de as dateFnsDe, type Locale as DateFnsLocale } from 'date-fns/locale'
import { DEFAULT_LOCALE, INTL_LOCALE, isLocale, type Locale } from '@/i18n/config'

const DATE_FNS_LOCALES: Record<Locale, DateFnsLocale> = { de: dateFnsDe }

/** Aktuelle Sprache: im Browser aus `<html lang>`, sonst Standard */
export function currentLocale(): Locale {
  if (typeof document !== 'undefined') {
    const lang = document.documentElement.lang
    if (isLocale(lang)) return lang
  }
  return DEFAULT_LOCALE
}

function intlTag(locale?: Locale): string {
  return INTL_LOCALE[locale ?? currentLocale()]
}

type DateInput = Date | string | number

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value)
}

// Intl-Formatter sind teuer im Aufbau – je Sprache und Optionen einmal anlegen
type CachedFormatter = Intl.DateTimeFormat | Intl.NumberFormat | Intl.Collator | Intl.ListFormat | Intl.DisplayNames
const cache = new Map<string, CachedFormatter>()
function cached<T extends CachedFormatter>(
  key: string,
  create: () => T
): T {
  let f = cache.get(key) as T | undefined
  if (!f) {
    f = create()
    cache.set(key, f)
  }
  return f
}

function dateFormatter(tag: string, opts?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return cached(`d|${tag}|${JSON.stringify(opts ?? {})}`, () => new Intl.DateTimeFormat(tag, opts))
}

function numberFormatter(tag: string, opts?: Intl.NumberFormatOptions): Intl.NumberFormat {
  return cached(`n|${tag}|${JSON.stringify(opts ?? {})}`, () => new Intl.NumberFormat(tag, opts))
}

/** Datum ohne Uhrzeit („4.12.2026“; mit Optionen z. B. „4. Dezember 2026“) – wie `toLocaleDateString` */
export function formatDate(value: DateInput, opts?: Intl.DateTimeFormatOptions, locale?: Locale): string {
  const options = opts ?? { year: 'numeric', month: 'numeric', day: 'numeric' }
  return dateFormatter(intlTag(locale), options).format(toDate(value))
}

/** Datum mit Uhrzeit („4.12.2026, 14:30:00“) – wie `toLocaleString` */
export function formatDateTime(value: DateInput, opts?: Intl.DateTimeFormatOptions, locale?: Locale): string {
  const options = opts ?? {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }
  return dateFormatter(intlTag(locale), options).format(toDate(value))
}

/** Zeitraum („4.–10.12.2026“) über `Intl.DateTimeFormat.formatRange` */
export function formatDateRange(
  start: DateInput,
  end: DateInput,
  opts?: Intl.DateTimeFormatOptions,
  locale?: Locale
): string {
  const options = opts ?? { year: 'numeric', month: 'numeric', day: 'numeric' }
  return dateFormatter(intlTag(locale), options).formatRange(toDate(start), toDate(end))
}

/** Zahl („1.234,5“) – wie `toLocaleString` auf Zahlen */
export function formatNumber(value: number, opts?: Intl.NumberFormatOptions, locale?: Locale): string {
  return numberFormatter(intlTag(locale), opts).format(value)
}

/** Geldbetrag („1.234,50 €“) */
export function formatCurrency(
  value: number,
  currency = 'EUR',
  opts?: Omit<Intl.NumberFormatOptions, 'style' | 'currency'>,
  locale?: Locale
): string {
  return numberFormatter(intlTag(locale), { ...opts, style: 'currency', currency }).format(value)
}

/** Texte sprachgerecht vergleichen (Umlaute, Groß/klein) – für `sort` statt `localeCompare(…, 'de')` */
export function compareText(a: string, b: string, locale?: Locale): number {
  const tag = intlTag(locale)
  return cached(`c|${tag}`, () => new Intl.Collator(tag)).compare(a, b)
}

/** Aufzählung („A, B und C“ bzw. mit `disjunction` „A, B oder C“) */
export function formatList(
  items: readonly string[],
  type: 'conjunction' | 'disjunction' = 'conjunction',
  locale?: Locale
): string {
  const tag = intlTag(locale)
  return cached(`l|${tag}|${type}`, () => new Intl.ListFormat(tag, { style: 'long', type })).format(items)
}

/**
 * Land aus ISO-3166-1-alpha-2-Code („DE“ → „Deutschland“, #415). Andere Werte (Altdaten, unbekannte
 * Länder) kommen unverändert zurück; leer → leerer Text.
 */
export function formatLand(wert: string | null | undefined, locale?: Locale): string {
  const t = (wert ?? '').trim()
  if (!/^[A-Z]{2}$/.test(t)) return t
  const tag = intlTag(locale)
  try {
    return cached(`r|${tag}`, () => new Intl.DisplayNames(tag, { type: 'region', fallback: 'code' })).of(t) ?? t
  } catch {
    return t
  }
}

/** Locale-Objekt für date-fns (`format`, `formatDistance`, Kalender) */
export function dateFnsLocale(locale?: Locale): DateFnsLocale {
  return DATE_FNS_LOCALES[locale ?? currentLocale()]
}
