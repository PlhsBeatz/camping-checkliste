/**
 * Feste Fehlercodes der API (#347). Der Client übersetzt anhand des Codes; `error` bleibt als
 * deutscher Rückfalltext für ältere Clients in der Antwort.
 *
 * Antwortformat: `{ success: false, code: 'not_found', error: '…' }`,
 * bei `validation` zusätzlich `fields: [{ path: 'titel', message: '…' }]`.
 *
 * Bewusst ohne Next-/Server-Abhängigkeiten – auch im Client importierbar.
 */

export const API_ERROR_CODES = [
  'validation',
  'unauthorized',
  /** Anmeldung: E-Mail/Passwort bzw. aktuelles Passwort falsch */
  'invalid_credentials',
  /** Anmeldung: zu viele Fehlversuche, Sperre läuft */
  'too_many_attempts',
  'forbidden',
  /** Angemeldet, aber in keinem Team Mitglied (#402) */
  'no_membership',
  /** Aktives Team ist gesperrt bzw. zur Löschung vorgemerkt (#402) */
  'tenant_locked',
  /** Client erwartet ein anderes Team als das aufgelöste (Header `x-campcheck-team`, #405) – neu laden */
  'team_gewechselt',
  'not_found',
  'method_not_allowed',
  'conflict',
  'payload_too_large',
  'unsupported_media_type',
  'unprocessable',
  'quota_exceeded',
  /** Modul im aktiven Team aus, vom Betreiber gesperrt oder plattformweit nicht eingerichtet (#255) */
  'module_disabled',
  /** Plattformweit nicht eingerichtet (Schlüssel/Bindung fehlt: R2, Google, OpenRouter …, #414) */
  'not_configured',
  'internal',
  'upstream',
  'unavailable',
] as const

export type ApiErrorCode = (typeof API_ERROR_CODES)[number]

/** Feldhinweis bei `validation` (Pfad wie `items.0.anzahl`, leer für den ganzen Body) */
export interface ApiFieldError {
  path: string
  message: string
}

const CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: 'validation',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  409: 'conflict',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  422: 'unprocessable',
  429: 'quota_exceeded',
  500: 'internal',
  502: 'upstream',
  503: 'unavailable',
}

/** Rückfall-Code für Antworten, die keinen eigenen Code mitgeben */
export function apiErrorCodeForStatus(status: number): ApiErrorCode {
  return CODE_BY_STATUS[status] ?? (status >= 500 ? 'internal' : 'validation')
}

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && (API_ERROR_CODES as readonly string[]).includes(value)
}

/** Deutscher Standardtext je Code – wenn `ApiError` ohne eigene Meldung geworfen wird */
export const API_ERROR_DEFAULT_MESSAGES: Record<ApiErrorCode, string> = {
  validation: 'Ungültige Eingabe',
  unauthorized: 'Nicht angemeldet',
  invalid_credentials: 'Ungültige E-Mail oder Passwort',
  too_many_attempts: 'Zu viele fehlgeschlagene Anmeldeversuche',
  forbidden: 'Das darfst du in diesem Team nicht.',
  no_membership: 'Dein Konto gehört zu keinem Team',
  tenant_locked: 'Dieses Team ist gesperrt',
  team_gewechselt: 'Das aktive Team hat sich geändert – bitte neu laden',
  not_found: 'Nicht gefunden',
  method_not_allowed: 'Methode nicht erlaubt',
  conflict: 'Jemand anderes hat das gerade geändert. Bitte neu laden.',
  payload_too_large: 'Datei zu groß',
  unsupported_media_type: 'Format nicht unterstützt',
  unprocessable: 'Inhalt konnte nicht verarbeitet werden',
  quota_exceeded: 'Für diesen Monat ist das Limit erreicht.',
  module_disabled: 'Diese Funktion ist in deinem Team nicht eingeschaltet',
  not_configured: 'Diese Funktion ist auf dem Server nicht eingerichtet',
  internal: 'Das hat nicht geklappt. Bitte noch einmal versuchen.',
  upstream: 'Der Dienst antwortet gerade nicht.',
  unavailable: 'Das geht gerade nicht. Bitte später noch einmal versuchen.',
}
