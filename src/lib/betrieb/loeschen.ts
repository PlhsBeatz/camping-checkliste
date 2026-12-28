/**
 * Endgültiges Löschen eines Teams (#410, Rest aus #407): alle Zeilen mit seiner `mandant_id` und seine
 * Dateien in R2. Läuft im täglichen Plattform-Lauf für Teams, deren Löschfrist abgelaufen ist.
 *
 * Die Team-Spalten haben keine Fremdschlüssel auf `mandanten` (nachträglich ergänzt), deshalb wird jede
 * Tabelle ausdrücklich geleert – `betrieb-loeschen.test.ts` prüft, dass die Liste jede Tabelle mit
 * `mandant_id` erfasst. Konten (`users`) bleiben bestehen; wer nur in diesem Team war, hat danach
 * keine Mitgliedschaft mehr. Das Betreiber-Protokoll bleibt erhalten.
 */
import type { D1Database, R2Bucket } from '@cloudflare/workers-types'
import { TEAM_SICHERUNG_TABELLEN } from '@/lib/data-backup/tables'
import { R2_TEAM_TABELLEN } from '@/lib/data-backup/team-import'
import { istAltTeamSchluessel, teamR2Praefix } from '@/lib/r2-team'
import { protokollAnweisung } from './protokoll'

/** Team-Tabellen außerhalb der Team-Sicherung – vor den gesicherten Tabellen leeren */
const WEITERE_TEAM_TABELLEN = [
  'einladungen',
  'mandant_mitglieder',
  'integration_webhook_deliveries',
  'integration_webhooks',
  'integration_tokens',
  'integration_vacation_state',
  'integration_ical_cache',
  'integration_calendar_token',
  'api_nutzung',
  'app_einstellungen',
  'ausruestung_importe',
  'ausruestung_loeschungen',
  'tageslauf_stand',
  'mandant_module',
  'api_kontingente',
] as const

/** Reihenfolge: zuerst abhängige Tabellen (Team-Sicherung rückwärts = Kinder vor Eltern) */
export const TEAM_LOESCHREIHENFOLGE: readonly string[] = [
  ...WEITERE_TEAM_TABELLEN,
  ...[...TEAM_SICHERUNG_TABELLEN].reverse(),
]

/** Tabellen mit `mandant_id`, die beim Löschen eines Teams bewusst bleiben */
export const NICHT_GELOESCHT = new Set(['betrieb_protokoll'])

/** Dateien des Teams: alles unter `m/<team>/` plus Altschlüssel aus seinen Datensätzen */
async function loescheTeamDateien(db: D1Database, bucket: R2Bucket, mandantId: string): Promise<number> {
  const schluessel = new Set<string>()
  const sql = R2_TEAM_TABELLEN.map(
    (t) => `SELECT r2_object_key AS v FROM ${t} WHERE mandant_id = ?1 AND r2_object_key IS NOT NULL AND r2_object_key != ''`
  ).join(' UNION ')
  const { results } = await db.prepare(sql).bind(mandantId).all<{ v: string }>()
  // Nur Altschlüssel des Teams – ein Verweis auf `backups/…` oder `wwk/…` löscht keine Plattformdateien
  for (const r of results ?? []) if (istAltTeamSchluessel(r.v)) schluessel.add(r.v)

  let cursor: string | undefined
  do {
    const liste = await bucket.list({ prefix: teamR2Praefix(mandantId), cursor, limit: 1000 })
    for (const o of liste.objects) schluessel.add(o.key)
    cursor = liste.truncated ? liste.cursor : undefined
  } while (cursor)

  const alle = [...schluessel]
  for (let i = 0; i < alle.length; i += 1000) await bucket.delete(alle.slice(i, i + 1000))
  return alle.length
}

export async function loescheMandantEndgueltig(
  db: D1Database,
  bucket: R2Bucket | null,
  mandantId: string
): Promise<{ tabellen: number; dateien: number }> {
  const dateien = bucket ? await loescheTeamDateien(db, bucket, mandantId) : 0
  const name = (await db.prepare('SELECT name FROM mandanten WHERE id = ?').bind(mandantId).first<{ name: string }>())?.name
  await db.batch([
    ...TEAM_LOESCHREIHENFOLGE.map((t) => db.prepare(`DELETE FROM ${t} WHERE mandant_id = ?`).bind(mandantId)),
    db.prepare('UPDATE users SET letzter_mandant_id = NULL WHERE letzter_mandant_id = ?').bind(mandantId),
    db.prepare('DELETE FROM mandanten WHERE id = ?').bind(mandantId),
    protokollAnweisung(db, null, 'mandant_geloescht', mandantId, {
      name: name ?? null,
      tabellen: TEAM_LOESCHREIHENFOLGE.length,
      dateien,
    }),
  ])
  return { tabellen: TEAM_LOESCHREIHENFOLGE.length, dateien }
}

/** Plattform-Lauf: Teams mit abgelaufener Löschfrist endgültig entfernen (höchstens `limit` je Lauf) */
export async function loescheFaelligeMandanten(
  db: D1Database,
  bucket: R2Bucket | null,
  heute: string,
  limit = 2
): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT id FROM mandanten WHERE status = 'loeschung_angefordert' AND loeschen_ab IS NOT NULL AND loeschen_ab <= ?
       ORDER BY loeschen_ab, id LIMIT ?`
    )
    .bind(heute, limit)
    .all<{ id: string }>()
  const geloescht: string[] = []
  for (const { id } of results ?? []) {
    await loescheMandantEndgueltig(db, bucket, id)
    geloescht.push(id)
  }
  return geloescht
}
