/**
 * Nutzung kostenpflichtiger externer APIs (#352): Google (Maps/Places/Routen) und OpenRouter.
 * Eine Zeile je Team/Anbieter/Modul/Monat, je Aufruf ein UPSERT – Grundlage für Kontingente je Team.
 * `mandant_id` NULL = Aufruf ohne Team (z. B. teamübergreifende Packmuster); diese Zeilen sieht
 * kein Team, sondern später die Betreiber-Ansicht (#403).
 */

import type { D1Database } from '@cloudflare/workers-types'
import { getDB } from '@/lib/db/client'
import { runInBackground } from '@/lib/wait-until'

export type ApiAnbieter = 'google' | 'openrouter'

/** OpenRouter: Funktion, die das Modell aufruft */
export type OpenRouterModul =
  | 'buchungsanalyse'
  | 'kategorievorschlag'
  | 'platzplan'
  | 'wohnwagen_katalog'
  | 'xor_bestaetigung'

/** Google: abgerechnete SKU des serverseitigen Aufrufs */
export type GoogleSku =
  | 'places_details'
  | 'places_details_legacy'
  | 'places_text_search'
  | 'places_nearby'
  | 'places_photo'
  | 'directions'
  | 'distance_matrix'

export interface ApiNutzungEintrag {
  anbieter: ApiAnbieter
  modul: string
  aufrufe?: number
  tokensEin?: number
  tokensAus?: number
  /** Kosten in Millionstel US-Dollar */
  kostenMikroUsd?: number
  /** Team, dem der Aufruf zugerechnet wird; `null` nur für Aufrufe ohne Team */
  mandantId: string | null
}

export interface ApiNutzungZeile {
  monat: string
  anbieter: ApiAnbieter
  modul: string
  aufrufe: number
  tokens_ein: number
  tokens_aus: number
  kosten_mikro_usd: number
}

/** Abrechnungsmonat `YYYY-MM` (UTC) */
export function apiNutzungMonat(date: Date = new Date()): string {
  return date.toISOString().slice(0, 7)
}

/** USD (OpenRouter `usage.cost`) → Millionstel USD; ungültige Werte → 0 */
export function usdZuMikro(usd: unknown): number {
  return typeof usd === 'number' && Number.isFinite(usd) && usd > 0 ? Math.round(usd * 1_000_000) : 0
}

function ganzzahl(n: number | undefined): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

export async function recordApiNutzung(
  db: D1Database,
  eintrag: ApiNutzungEintrag,
  monat: string = apiNutzungMonat()
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO api_nutzung (mandant_id, anbieter, modul, monat, aufrufe, tokens_ein, tokens_aus, kosten_mikro_usd)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (COALESCE(mandant_id, ''), anbieter, modul, monat) DO UPDATE SET
         aufrufe = aufrufe + excluded.aufrufe,
         tokens_ein = tokens_ein + excluded.tokens_ein,
         tokens_aus = tokens_aus + excluded.tokens_aus,
         kosten_mikro_usd = kosten_mikro_usd + excluded.kosten_mikro_usd,
         updated_at = datetime('now')`
    )
    .bind(
      eintrag.mandantId,
      eintrag.anbieter,
      eintrag.modul,
      monat,
      eintrag.aufrufe ?? 1,
      ganzzahl(eintrag.tokensEin),
      ganzzahl(eintrag.tokensAus),
      ganzzahl(eintrag.kostenMikroUsd)
    )
    .run()
}

/**
 * Nutzung im Hintergrund erfassen (waitUntil) – blockiert die Antwort nicht und
 * lässt den eigentlichen API-Aufruf nie an der Messung scheitern.
 */
export function trackApiNutzung(eintrag: ApiNutzungEintrag): void {
  void runInBackground(
    (async () => {
      try {
        const db = await getDB()
        await recordApiNutzung(db, eintrag)
      } catch (err) {
        console.warn('API-Nutzung erfassen fehlgeschlagen:', err)
      }
    })()
  )
}

/** Nutzung des Teams in den letzten `monate` Monaten (inkl. laufendem), neueste zuerst */
export async function listApiNutzung(
  db: D1Database,
  mandantId: string,
  monate = 12
): Promise<ApiNutzungZeile[]> {
  const ab = new Date()
  ab.setUTCDate(1)
  ab.setUTCMonth(ab.getUTCMonth() - (Math.max(1, monate) - 1))
  const res = await db
    .prepare(
      `SELECT monat, anbieter, modul,
              SUM(aufrufe) AS aufrufe, SUM(tokens_ein) AS tokens_ein,
              SUM(tokens_aus) AS tokens_aus, SUM(kosten_mikro_usd) AS kosten_mikro_usd
       FROM api_nutzung
       WHERE mandant_id = ? AND monat >= ?
       GROUP BY monat, anbieter, modul
       ORDER BY monat DESC, anbieter, modul`
    )
    .bind(mandantId, apiNutzungMonat(ab))
    .all<ApiNutzungZeile>()
  return res.results ?? []
}
