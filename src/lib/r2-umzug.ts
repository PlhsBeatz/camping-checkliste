/**
 * Umzug der Bestandsdateien eines Teams in den Team-Bereich `m/<team>/…` (#407).
 *
 * Je Aufruf nur ein kleiner Stapel (Free Tier: CPU und Laufzeit), der Aufrufer wiederholt, bis
 * nichts mehr offen ist. Ablauf je Datei: kopieren → alle Verweise des Teams umstellen → Altdatei
 * löschen. Wiederholbar: Bricht ein Lauf nach dem Kopieren ab, wird die Datei beim nächsten Lauf
 * erneut kopiert (Überschreiben ist harmlos); fehlt die Altdatei, aber die neue liegt schon da,
 * wird nur der Verweis nachgezogen.
 */
import type { D1Database, R2Bucket } from '@cloudflare/workers-types'
import { R2_TEAM_TABELLEN, fremdeR2Schluessel } from '@/lib/data-backup/team-import'
import { hatTeamPraefix, istAltTeamSchluessel, umzugsZiel } from '@/lib/r2-team'

/** Dateien je Aufruf – je Datei drei R2-Zugriffe plus anteilig eine D1-Batch */
export const R2_UMZUG_STAPEL = 10

/** Altschlüssel (ohne `m/`) des Teams aus allen Tabellen mit R2-Verweis */
function altSchluesselSql(mitLimit: boolean): string {
  const teile = R2_TEAM_TABELLEN.map(
    (t) =>
      `SELECT r2_object_key AS v FROM ${t} WHERE mandant_id = ?1 AND r2_object_key IS NOT NULL AND r2_object_key != '' AND r2_object_key NOT LIKE 'm/%'`
  ).join(' UNION ')
  return mitLimit ? `${teile} ORDER BY v LIMIT ?2` : `SELECT COUNT(*) AS n FROM (${teile})`
}

export async function zaehleOffeneR2Umzuege(db: D1Database, mandantId: string): Promise<number> {
  const row = await db.prepare(altSchluesselSql(false)).bind(mandantId).first<{ n: number }>()
  return Number(row?.n ?? 0)
}

export interface R2UmzugErgebnis {
  umgezogen: number
  /** Datei fehlte in R2 – nur der Verweis wurde umgestellt */
  ohneDatei: number
  /** Datei wird auch von einem anderen Team verwendet – nicht angefasst */
  uebersprungen: string[]
  fehler: string[]
  offen: number
}

export async function zieheR2DateienUm(
  db: D1Database,
  bucket: R2Bucket,
  mandantId: string,
  stapel: number = R2_UMZUG_STAPEL
): Promise<R2UmzugErgebnis> {
  const { results } = await db.prepare(altSchluesselSql(true)).bind(mandantId, stapel).all<{ v: string }>()
  const schluessel = (results ?? []).map((r) => r.v).filter((k) => !hatTeamPraefix(k))

  const ergebnis: R2UmzugErgebnis = { umgezogen: 0, ohneDatei: 0, uebersprungen: [], fehler: [], offen: 0 }
  if (schluessel.length > 0) {
    // Teilt sich ein anderes Team die Datei, würde der Umzug dort den Verweis brechen
    const fremd = await fremdeR2Schluessel(db, mandantId, schluessel)
    for (const alt of schluessel) {
      // Nur echte Altschlüssel eines Teams – nie Plattformpfade (`backups/…`, `wwk/…`) ins Team kopieren
      if (fremd.has(alt) || !istAltTeamSchluessel(alt)) {
        ergebnis.uebersprungen.push(alt)
        continue
      }
      const neu = umzugsZiel(mandantId, alt)
      try {
        const obj = await bucket.get(alt)
        if (obj) {
          await bucket.put(neu, await obj.arrayBuffer(), { httpMetadata: obj.httpMetadata })
        } else if (!(await bucket.head(neu))) {
          ergebnis.ohneDatei++
        }
        await db.batch(
          R2_TEAM_TABELLEN.map((t) =>
            db
              .prepare(`UPDATE ${t} SET r2_object_key = ? WHERE mandant_id = ? AND r2_object_key = ?`)
              .bind(neu, mandantId, alt)
          )
        )
        if (obj) await bucket.delete(alt)
        ergebnis.umgezogen++
      } catch (e) {
        ergebnis.fehler.push(`${alt}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  }
  ergebnis.offen = await zaehleOffeneR2Umzuege(db, mandantId)
  return ergebnis
}
