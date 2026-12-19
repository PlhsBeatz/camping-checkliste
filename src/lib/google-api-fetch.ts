/**
 * Serverseitige Google-API-Aufrufe mit Nutzungszählung je SKU (#352).
 * Gezählt wird jeder Aufruf, der Google erreicht – unabhängig vom Ergebnis.
 */

import { trackApiNutzung, type GoogleSku } from '@/lib/db/api-nutzung'
import { pruefeFremdApi } from '@/lib/fremd-api-zugang'

/**
 * `mandantId`: Team, dem der Aufruf zugerechnet wird (#403). Vorher: Modul „Google-Dienste“ im Team an
 * und Kontingent nicht erschöpft (#255), sonst `ApiError`.
 */
export async function googleFetch(
  sku: GoogleSku,
  mandantId: string,
  input: string | URL,
  init?: RequestInit
): Promise<Response> {
  await pruefeFremdApi(mandantId, sku)
  trackApiNutzung({ anbieter: 'google', modul: sku, mandantId })
  return fetch(input, init)
}
