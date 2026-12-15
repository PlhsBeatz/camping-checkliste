/**
 * Serverseitige Google-API-Aufrufe mit Nutzungszählung je SKU (#352).
 * Gezählt wird jeder Aufruf, der Google erreicht – unabhängig vom Ergebnis.
 */

import { trackApiNutzung, type GoogleSku } from '@/lib/db/api-nutzung'

/**
 * `mandantId`: Team, dem der Aufruf zugerechnet wird (#403); `null` nur für Aufrufe ohne Team,
 * mit Begründung am Aufrufer.
 */
export function googleFetch(
  sku: GoogleSku,
  mandantId: string | null,
  input: string | URL,
  init?: RequestInit
): Promise<Response> {
  trackApiNutzung({ anbieter: 'google', modul: sku, mandantId })
  return fetch(input, init)
}
