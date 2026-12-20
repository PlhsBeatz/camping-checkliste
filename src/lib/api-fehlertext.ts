/**
 * Fehlertext einer API-Antwort für die Anzeige (#414): Der Client übersetzt über den Code.
 *
 * Fachliche Codes (Datei zu groß, Modul aus, nicht eingerichtet, Anmeldung …) kommen immer aus
 * `messages/<sprache>.json` (`apiFehler`). Bei allgemeinen Codes (`validation`, `not_found`, `internal` …)
 * ist der Text des Servers genauer („Campingplatz nicht gefunden“) und hat Vorrang.
 * Client- und servertauglich, außerhalb von React nutzbar.
 */
import { createTranslator } from 'next-intl'
import { isApiErrorCode, type ApiErrorCode } from '@/lib/api-error-codes'
import { currentLocale } from '@/lib/i18n/format'
import { nachrichten } from '@/lib/i18n/messages'

/** Codes, deren Meldung der Client selbst übersetzt – der Servertext ist hier nur Rückfall */
const FACHLICHE_CODES: ReadonlySet<ApiErrorCode> = new Set<ApiErrorCode>([
  'unauthorized',
  'invalid_credentials',
  'too_many_attempts',
  'no_membership',
  'tenant_locked',
  'team_gewechselt',
  'method_not_allowed',
  'payload_too_large',
  'unsupported_media_type',
  'quota_exceeded',
  'module_disabled',
  'not_configured',
  'unavailable',
])

function fehlerT() {
  const locale = currentLocale()
  return createTranslator({ locale, messages: nachrichten(locale), namespace: 'apiFehler' })
}

/** Übersetzter Standardtext eines Codes */
export function apiFehlerCodeText(code: ApiErrorCode): string {
  return fehlerT()(code)
}

/**
 * Anzeigetext aus einer API-Antwort `{ code?, error? }` – `undefined`, wenn sie keinen enthält
 * (dann greift der eigene Rückfalltext der Aufrufer: `apiFehlertext(json) ?? t('saveFailed')`).
 */
export function apiFehlertext(antwort: unknown): string | undefined {
  if (!antwort || typeof antwort !== 'object') return undefined
  const { code, error } = antwort as { code?: unknown; error?: unknown }
  const text = typeof error === 'string' && error.trim() ? error : undefined
  if (isApiErrorCode(code) && (FACHLICHE_CODES.has(code) || !text)) return apiFehlerCodeText(code)
  return text
}

/** Text für einen fehlgeschlagenen Aufruf ohne verwertbare Antwort („Anfrage fehlgeschlagen (500)“) */
export function anfrageFehlgeschlagenText(status: number): string {
  return fehlerT()('anfrageFehlgeschlagen', { status })
}
