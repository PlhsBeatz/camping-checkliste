/**
 * Serverseitige Google-API-Aufrufe mit Nutzungszählung je SKU (#352).
 * Gezählt wird jeder Aufruf, der Google erreicht – unabhängig vom Ergebnis.
 */

import { trackApiNutzung, type GoogleSku } from '@/lib/db/api-nutzung'

/**
 * `mandantId`: Team, dem der Aufruf zugerechnet wird (#403).
 */
export function googleFetch(
  sku: GoogleSku,
  mandantId: string,
  input: string | URL,
  init?: RequestInit
): Promise<Response> {
  trackApiNutzung({ anbieter: 'google', modul: sku, mandantId })
  return fetch(input, init)
}
