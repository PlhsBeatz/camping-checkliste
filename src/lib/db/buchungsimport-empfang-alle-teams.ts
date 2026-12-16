/**
 * Lesen über alle Teams – nur für den E-Mail-Empfang des Buchungsimports (#403).
 * Es gibt eine Import-Adresse für alle Teams; der Empfang ermittelt das Team einer Mail erst aus
 * dem Absender und braucht dafür Konten und Absenderlisten aller Teams. Im SQL-Wächter als
 * Ausnahme eingetragen; entfällt mit einer eigenen Adresse je Team (Plan §6.3).
 */

import type { D1Database } from '@cloudflare/workers-types'
import { parseEinstellungWert, type AppEinstellungSchluessel } from '@/lib/db/app-einstellungen'

/** Werte aller Teams zu einem Schlüssel, mit Team */
export async function getAppEinstellungAlleTeams<T>(
  db: D1Database,
  schluessel: AppEinstellungSchluessel
): Promise<Array<{ mandantId: string; wert: T }>> {
  const res = await db
    .prepare('SELECT mandant_id, wert FROM app_einstellungen WHERE schluessel = ?')
    .bind(schluessel)
    .all<{ mandant_id: string; wert: string }>()
  const werte: Array<{ mandantId: string; wert: T }> = []
  for (const r of res.results ?? []) {
    const wert = parseEinstellungWert<T>(r.wert)
    if (wert != null) werte.push({ mandantId: r.mandant_id, wert })
  }
  return werte
}

export type MitgliedKonto = { email: string; rolle: string; mandant_id: string }

/** Login-Adressen und Rollen aller Mitgliedschaften aller Teams */
export async function listMitgliedKontenAlleTeams(db: D1Database): Promise<MitgliedKonto[]> {
  const res = await db
    .prepare('SELECT u.email, mm.rolle, mm.mandant_id FROM users u JOIN mandant_mitglieder mm ON mm.user_id = u.id')
    .all<MitgliedKonto>()
  return res.results ?? []
}
