/**
 * Serverseitige Google-API-Aufrufe mit Nutzungszählung je SKU (#352).
 * Gezählt wird jeder Aufruf, der Google erreicht – unabhängig vom Ergebnis.
 */

import { trackApiNutzung, type GoogleSku } from '@/lib/db/api-nutzung'

export function googleFetch(sku: GoogleSku, input: string | URL, init?: RequestInit): Promise<Response> {
  trackApiNutzung({ anbieter: 'google', modul: sku })
  return fetch(input, init)
}
