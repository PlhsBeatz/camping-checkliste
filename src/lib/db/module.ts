/**
 * Module und Kontingente je Team (#255). Kern ist immer an (siehe `lib/module.ts`); keine Zeile in
 * `mandant_module` heißt „aus“. Ein gesperrtes Modul (Betreiber) bleibt aus, egal was der Inhaber wählt.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import { apiNutzungMonat } from '@/lib/db/api-nutzung'
import { MODUL_FREMD_API, MODULE, modulPlattformVerfuegbar, type Modul } from '@/lib/module'

export interface ModulStand {
  modul: Modul
  /** Vom Inhaber eingeschaltet */
  aktiv: boolean
  /** Vom Betreiber gesperrt */
  gesperrt: boolean
  /** Fremd-API plattformweit eingerichtet (Module ohne Fremd-API: immer) */
  verfuegbar: boolean
  /** Wirksam: aktiv, nicht gesperrt, verfügbar */
  wirksam: boolean
  kontingent: { aufrufe: number | null; kostenMikroUsd: number | null } | null
  /** Nutzung im laufenden Monat (nur Module mit Fremd-API) */
  nutzung: { aufrufe: number; kostenMikroUsd: number } | null
}

/** Stand aller Module eines Teams – für Inhaber-Einstellungen und Betriebsbereich (3 Abfragen in einem Batch) */
export async function ladeModulStand(
  db: D1Database,
  mandantId: string,
  env: Record<string, unknown>,
  monat: string = apiNutzungMonat()
): Promise<ModulStand[]> {
  const [module, kontingente, nutzung] = await db.batch([
    db.prepare('SELECT modul, aktiv, gesperrt FROM mandant_module WHERE mandant_id = ?').bind(mandantId),
    db
      .prepare('SELECT modul, monat_limit_aufrufe, monat_limit_kosten_mikro_usd FROM api_kontingente WHERE mandant_id = ?')
      .bind(mandantId),
    db
      .prepare(
        `SELECT modul, SUM(aufrufe) AS aufrufe, SUM(kosten_mikro_usd) AS kosten
         FROM api_nutzung WHERE mandant_id = ? AND monat = ? GROUP BY modul`
      )
      .bind(mandantId, monat),
  ])
  const zeilen = new Map(
    ((module?.results ?? []) as Array<{ modul: string; aktiv: number; gesperrt: number }>).map((r) => [r.modul, r])
  )
  const grenzen = new Map(
    (
      (kontingente?.results ?? []) as Array<{
        modul: string
        monat_limit_aufrufe: number | null
        monat_limit_kosten_mikro_usd: number | null
      }>
    ).map((r) => [r.modul, r])
  )
  const verbrauch = new Map(
    ((nutzung?.results ?? []) as Array<{ modul: string; aufrufe: number; kosten: number }>).map((r) => [r.modul, r])
  )
  return MODULE.map((modul) => {
    const z = zeilen.get(modul)
    const aktiv = z?.aktiv === 1
    const gesperrt = z?.gesperrt === 1
    const verfuegbar = modulPlattformVerfuegbar(modul, env)
    const fremd = MODUL_FREMD_API[modul]
    const g = grenzen.get(modul)
    let n: ModulStand['nutzung'] = null
    if (fremd) {
      n = { aufrufe: 0, kostenMikroUsd: 0 }
      for (const key of fremd.nutzung) {
        const v = verbrauch.get(key)
        if (v) {
          n.aufrufe += Number(v.aufrufe ?? 0)
          n.kostenMikroUsd += Number(v.kosten ?? 0)
        }
      }
    }
    return {
      modul,
      aktiv,
      gesperrt,
      verfuegbar,
      wirksam: aktiv && !gesperrt && verfuegbar,
      kontingent: fremd
        ? { aufrufe: g?.monat_limit_aufrufe ?? null, kostenMikroUsd: g?.monat_limit_kosten_mikro_usd ?? null }
        : null,
      nutzung: n,
    }
  })
}

/** Inhaber: Modul ein-/ausschalten. `false`, wenn der Betreiber es gesperrt hat */
export async function setzeModulAktiv(db: D1Database, mandantId: string, modul: Modul, aktiv: boolean): Promise<boolean> {
  const r = await db
    .prepare(
      `INSERT INTO mandant_module (mandant_id, modul, aktiv) VALUES (?, ?, ?)
       ON CONFLICT (mandant_id, modul) DO UPDATE SET aktiv = excluded.aktiv, updated_at = datetime('now')
       WHERE mandant_module.gesperrt = 0`
    )
    .bind(mandantId, modul, aktiv ? 1 : 0)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

/** Betreiber: Modul sperren/freigeben (die Wahl des Inhabers bleibt erhalten) */
export function modulSperreAnweisung(db: D1Database, mandantId: string, modul: Modul, gesperrt: boolean) {
  return db
    .prepare(
      `INSERT INTO mandant_module (mandant_id, modul, gesperrt) VALUES (?, ?, ?)
       ON CONFLICT (mandant_id, modul) DO UPDATE SET gesperrt = excluded.gesperrt, updated_at = datetime('now')`
    )
    .bind(mandantId, modul, gesperrt ? 1 : 0)
}

/** Betreiber: monatliches Kontingent setzen (beide `null` = ohne Grenze) */
export function kontingentAnweisung(
  db: D1Database,
  mandantId: string,
  modul: Modul,
  kontingent: { aufrufe: number | null; kostenMikroUsd: number | null }
) {
  if (kontingent.aufrufe === null && kontingent.kostenMikroUsd === null) {
    return db.prepare('DELETE FROM api_kontingente WHERE mandant_id = ? AND modul = ?').bind(mandantId, modul)
  }
  return db
    .prepare(
      `INSERT INTO api_kontingente (mandant_id, modul, monat_limit_aufrufe, monat_limit_kosten_mikro_usd)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (mandant_id, modul) DO UPDATE SET monat_limit_aufrufe = excluded.monat_limit_aufrufe,
         monat_limit_kosten_mikro_usd = excluded.monat_limit_kosten_mikro_usd, updated_at = datetime('now')`
    )
    .bind(mandantId, modul, kontingent.aufrufe, kontingent.kostenMikroUsd)
}

/**
 * Vor jedem Fremd-API-Aufruf (#255): Modul im Team wirksam und Kontingent des Monats nicht erschöpft –
 * sonst `ApiError` 403 `module_disabled` bzw. 429 `quota_exceeded`. Eine D1-Abfrage.
 */
export async function pruefeFremdApiZugang(
  db: D1Database,
  mandantId: string,
  modul: Modul,
  env: Record<string, unknown>,
  monat: string = apiNutzungMonat()
): Promise<void> {
  const fremd = MODUL_FREMD_API[modul]
  if (!fremd) return
  if (!modulPlattformVerfuegbar(modul, env)) throw new ApiError(403, 'module_disabled')
  // Nummerierte Platzhalter: beide IN-Listen nutzen dieselben Werte ?4 …
  const platzhalter = fremd.nutzung.map((_, i) => `?${i + 4}`).join(', ')
  const row = await db
    .prepare(
      `SELECT
         (SELECT aktiv FROM mandant_module WHERE mandant_id = ?1 AND modul = ?2) AS aktiv,
         (SELECT gesperrt FROM mandant_module WHERE mandant_id = ?1 AND modul = ?2) AS gesperrt,
         k.monat_limit_aufrufe AS limit_aufrufe, k.monat_limit_kosten_mikro_usd AS limit_kosten,
         (SELECT COALESCE(SUM(aufrufe), 0) FROM api_nutzung
            WHERE mandant_id = ?1 AND monat = ?3 AND modul IN (${platzhalter})) AS aufrufe,
         (SELECT COALESCE(SUM(kosten_mikro_usd), 0) FROM api_nutzung
            WHERE mandant_id = ?1 AND monat = ?3 AND modul IN (${platzhalter})) AS kosten
       FROM (SELECT 1) LEFT JOIN api_kontingente k ON k.mandant_id = ?1 AND k.modul = ?2`
    )
    .bind(mandantId, modul, monat, ...fremd.nutzung)
    .first<{
      aktiv: number | null
      gesperrt: number | null
      limit_aufrufe: number | null
      limit_kosten: number | null
      aufrufe: number
      kosten: number
    }>()
  if (!row || row.aktiv !== 1 || row.gesperrt === 1) throw new ApiError(403, 'module_disabled')
  if (
    (row.limit_aufrufe !== null && row.aufrufe >= row.limit_aufrufe) ||
    (row.limit_kosten !== null && row.kosten >= row.limit_kosten)
  ) {
    throw new ApiError(429, 'quota_exceeded', 'Das monatliche Kontingent dieses Teams für diese Funktion ist erschöpft')
  }
}

/** Eingeschaltete, nicht gesperrte Module eines Teams – für Tageslauf und Hintergrundaufgaben */
export async function wirksameModule(db: D1Database, mandantId: string): Promise<Set<Modul>> {
  const { results } = await db
    .prepare('SELECT modul FROM mandant_module WHERE mandant_id = ? AND aktiv = 1 AND gesperrt = 0')
    .bind(mandantId)
    .all<{ modul: Modul }>()
  return new Set((results ?? []).map((r) => r.modul))
}

/** Teams, in denen die genannten Module eingeschaltet sind (für teamübergreifende Plattform-Aufgaben) */
export async function moduleAllerTeams(db: D1Database, module: readonly Modul[]): Promise<Map<string, Set<Modul>>> {
  const { results } = await db
    .prepare(
      `SELECT mandant_id, modul FROM mandant_module
       WHERE aktiv = 1 AND gesperrt = 0 AND modul IN (${module.map(() => '?').join(', ')})`
    )
    .bind(...module)
    .all<{ mandant_id: string; modul: Modul }>()
  const map = new Map<string, Set<Modul>>()
  for (const r of results ?? []) {
    const set = map.get(r.mandant_id) ?? new Set<Modul>()
    set.add(r.modul)
    map.set(r.mandant_id, set)
  }
  return map
}
