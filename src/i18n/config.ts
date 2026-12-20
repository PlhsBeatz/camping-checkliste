/**
 * Sprachen der App (#350) – client- und servertauglich.
 *
 * Die URL trägt keine Sprache (Pfade bleiben). Reihenfolge der Auflösung (#414):
 * Sprache des Nutzers → Sprache des Teams → Cookie `NEXT_LOCALE` → `Accept-Language` → Standard.
 * Solange nur Deutsch existiert, wird nichts davon gelesen (siehe `request.ts`).
 */

export const LOCALES = ['de'] as const

export type Locale = (typeof LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'de'

/** Cookie für eine bewusst gewählte Sprache (wie next-intl) */
export const LOCALE_COOKIE = 'NEXT_LOCALE'

/** Zeitzone für Server-Rendering und Formatierung (wie `app-timezone.ts`) */
export const DEFAULT_TIME_ZONE = 'Europe/Berlin'

/** BCP-47-Tag für `Intl` je Sprache (Region bestimmt z. B. Tausendertrennzeichen) */
export const INTL_LOCALE: Record<Locale, string> = {
  de: 'de-DE',
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
}

/** Sprachen aus `Accept-Language`, nach Gewichtung sortiert („de-AT,de;q=0.9,en;q=0.8“ → de-AT, de, en) */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return []
  return header
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';')
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
      const weight = q ? Number(q.slice(2)) : 1
      return { tag: tag.trim().toLowerCase(), weight: Number.isFinite(weight) ? weight : 0, index }
    })
    .filter((e) => e.tag && e.tag !== '*' && e.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
    .map((e) => e.tag)
}

/** Passende unterstützte Sprache zu einem Tag („de-AT“ → de) */
function matchLocale(tag: string | null | undefined): Locale | null {
  if (!tag) return null
  const lower = tag.toLowerCase()
  if (isLocale(lower)) return lower
  const base = lower.split('-')[0]
  return isLocale(base) ? base : null
}

/** Sprache für eine Anfrage bzw. einen Empfänger: Nutzer → Team → Cookie → Accept-Language → Standard */
export function resolveLocale(input: {
  userLocale?: string | null
  tenantLocale?: string | null
  cookieLocale?: string | null
  acceptLanguage?: string | null
}): Locale {
  return (
    matchLocale(input.userLocale) ??
    matchLocale(input.tenantLocale) ??
    matchLocale(input.cookieLocale) ??
    parseAcceptLanguage(input.acceptLanguage).map(matchLocale).find((l) => l !== null) ??
    DEFAULT_LOCALE
  )
}
