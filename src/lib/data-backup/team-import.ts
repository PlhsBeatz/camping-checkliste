/**
 * Schranken für den Import einer Team-Sicherung (#407): Eine Datei darf nur in das eigene Team
 * schreiben – keine Verweise auf Datensätze anderer Teams, keine fremden R2-Dateien.
 * Je Prüfung eine Abfrage (Werteliste als JSON über `json_each`, ohne Grenze von 100 Parametern).
 */
import type { D1Database } from '@cloudflare/workers-types'
import { R2_KEY_TABLES } from './r2-keys'

/** R2-Tabellen mit Team-Spalte (der Wohnwagen-Katalog ist teamübergreifend) */
const R2_TEAM_TABELLEN = R2_KEY_TABLES.filter((t) => t !== 'wohnwagen_katalog')

/** Präfix neuer R2-Schlüssel je Team (§5.4) – fremde Präfixe sind nie erlaubt */
function fremdesTeamPraefix(key: string, mandantId: string): boolean {
  return key.startsWith('m/') && !key.startsWith(`m/${mandantId}/`)
}

/**
 * R2-Schlüssel aus der Datei, die einem anderen Team gehören (dort in der DB verwendet oder mit
 * fremdem Präfix). Sonst könnte ein Foto-Eintrag des eigenen Teams auf fremde Dateien zeigen.
 */
export async function fremdeR2Schluessel(db: D1Database, mandantId: string, keys: string[]): Promise<Set<string>> {
  const fremd = new Set(keys.filter((k) => fremdesTeamPraefix(k, mandantId)))
  const rest = [...new Set(keys.filter((k) => !fremd.has(k)))]
  if (rest.length === 0) return fremd
  const sql = R2_TEAM_TABELLEN.map(
    (t) => `SELECT r2_object_key AS v FROM ${t} WHERE mandant_id != ?1 AND r2_object_key IN (SELECT value FROM json_each(?2))`
  ).join(' UNION ')
  const { results } = await db.prepare(sql).bind(mandantId, JSON.stringify(rest)).all<{ v: string }>()
  for (const r of results ?? []) fremd.add(r.v)
  return fremd
}

/** Welche der Schlüssel verwendet das Team in der DB? (nur diese Dateien dürfen geschrieben werden) */
export async function r2SchluesselDesTeams(db: D1Database, mandantId: string, keys: string[]): Promise<Set<string>> {
  const kandidaten = [...new Set(keys.filter((k) => !fremdesTeamPraefix(k, mandantId)))]
  if (kandidaten.length === 0) return new Set()
  const sql = R2_TEAM_TABELLEN.map(
    (t) => `SELECT r2_object_key AS v FROM ${t} WHERE mandant_id = ?1 AND r2_object_key IN (SELECT value FROM json_each(?2))`
  ).join(' UNION ')
  const { results } = await db.prepare(sql).bind(mandantId, JSON.stringify(kandidaten)).all<{ v: string }>()
  return new Set((results ?? []).map((r) => r.v))
}

export interface Verweis {
  /** Spalte der importierten Tabelle */
  from: string
  /** Referenzierte Tabelle (mit Team-Spalte) und Spalte */
  table: string
  to: string
}

/**
 * Zeilen, deren Verweise nicht auf Datensätze des eigenen Teams zeigen (Index in `rows`).
 * `zusaetzlich` je referenzierter Tabelle: Werte, die als vorhanden gelten (Probelauf bzw.
 * Selbstverweise innerhalb derselben Datei). Eine Abfrage für alle Verweise der Tabelle.
 */
export async function zeilenMitFremdenVerweisen(
  db: D1Database,
  mandantId: string,
  rows: Record<string, unknown>[],
  verweise: Verweis[],
  zusaetzlich: (table: string, to: string) => Set<string>
): Promise<Set<number>> {
  const offen = verweise
    .map((v) => {
      const extra = zusaetzlich(v.table, v.to)
      const werte = [
        ...new Set(rows.map((r) => r[v.from]).filter((w): w is string | number => typeof w === 'string' || typeof w === 'number').map(String)),
      ].filter((w) => !extra.has(w))
      return { v, werte, extra }
    })
  const mitWerten = offen.filter((o) => o.werte.length > 0)
  const vorhanden = new Map<number, Set<string>>()
  if (mitWerten.length > 0) {
    const stmts = mitWerten.map((o) =>
      db
        .prepare(
          `SELECT CAST(${o.v.to} AS TEXT) AS w FROM ${o.v.table} WHERE mandant_id = ? AND CAST(${o.v.to} AS TEXT) IN (SELECT value FROM json_each(?))`
        )
        .bind(mandantId, JSON.stringify(o.werte))
    )
    const res = await db.batch<{ w: string }>(stmts)
    mitWerten.forEach((o, i) => vorhanden.set(offen.indexOf(o), new Set((res[i]?.results ?? []).map((r) => r.w))))
  }
  const schlecht = new Set<number>()
  rows.forEach((row, idx) => {
    offen.forEach((o, i) => {
      const w = row[o.v.from]
      if (w === null || w === undefined || w === '') return
      const s = String(w)
      if (o.extra.has(s) || vorhanden.get(i)?.has(s)) return
      schlecht.add(idx)
    })
  })
  return schlecht
}
