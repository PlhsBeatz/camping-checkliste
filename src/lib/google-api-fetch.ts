/**
 * Serverseitige Google-API-Aufrufe mit Nutzungszählung je SKU (#352).
 * Gezählt wird jeder Aufruf, der Google erreicht – unabhängig vom Ergebnis.
 */

import { trackApiNutzung, type GoogleSku } from '@/lib/db/api-nutzung'
import { pruefeFremdApi } from '@/lib/fremd-api-zugang'
import { logger } from '@/lib/logger'

/**
 * Ablehnungen von Google ins Log (#472) – sonst sieht ein gesperrter Schlüssel oder ein erschöpftes
 * Kontingent in der App nur wie „keine Daten“ aus. Nur Status und Grund, nie die URL (enthält den Schlüssel).
 */
async function protokolliereFehler(sku: GoogleSku, res: Response): Promise<void> {
  let grund: string | undefined
  let meldung: string | undefined
  try {
    const json = (await res.clone().json()) as {
      error?: { status?: string; message?: string; details?: Array<{ reason?: string }> }
    }
    grund = json.error?.details?.find((d) => d.reason)?.reason ?? json.error?.status
    meldung = json.error?.message?.replace(/AIza[\w-]+/g, '…').slice(0, 300)
  } catch {
    /* kein JSON */
  }
  logger.warn('Google-API lehnt Aufruf ab', undefined, { sku, status: res.status, grund, meldung })
}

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
  const res = await fetch(input, init)
  if (!res.ok) await protokolliereFehler(sku, res)
  return res
}
