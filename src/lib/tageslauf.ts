/**
 * Steuerung des Tageslaufs je Team (#408, Plan §5.4).
 *
 * Der Cron feuert stündlich. Je Aufruf werden höchstens `TEAMS_JE_LAUF` Teams bearbeitet, deren
 * Ortszeit (`mandanten.zeitzone`) `TAGESLAUF_AB_STUNDE` erreicht hat und die für ihren heutigen
 * Kalendertag noch nicht gelaufen sind (Cursor: `tageslauf_stand`). Plattformweite Aufgaben
 * (Platzplan-Suche, Datenprüfung, iCal, Feedback) laufen einmal täglich im Aufruf um 05:00 UTC.
 *
 * Ohne Next-Abhängigkeiten: `worker.ts` fragt vor dem Aufruf der Route, ob es überhaupt etwas zu tun gibt.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { APP_TIMEZONE } from '@/lib/app-timezone'

export const TAGESLAUF_AB_STUNDE = 5
export const TEAMS_JE_LAUF = 2
/** UTC-Stunde des Aufrufs, der zusätzlich die Plattform-Aufgaben erledigt */
export const PLATTFORM_UTC_STUNDE = 5

export function gueltigeZeitzone(zeitzone: string | null | undefined): string {
  if (!zeitzone) return APP_TIMEZONE
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zeitzone })
    return zeitzone
  } catch {
    return APP_TIMEZONE
  }
}

/** Kalendertag (YYYY-MM-DD) und Stunde (0–23) in der Zeitzone */
export function ortszeit(now: Date, zeitzone: string): { datum: string; stunde: number } {
  const teile = new Intl.DateTimeFormat('en-CA', {
    timeZone: gueltigeZeitzone(zeitzone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const wert = (t: string) => teile.find((p) => p.type === t)?.value ?? ''
  return { datum: `${wert('year')}-${wert('month')}-${wert('day')}`, stunde: Number(wert('hour')) }
}

export interface TageslaufTeam {
  id: string
  zeitzone: string
  /** Kalendertag in der Team-Zeitzone */
  heute: string
}

/** Teams, die jetzt dran sind – am längsten nicht gelaufene zuerst */
export async function offeneTeamsFuerTageslauf(
  db: D1Database,
  now: Date,
  limit: number = TEAMS_JE_LAUF
): Promise<TageslaufTeam[]> {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.zeitzone, s.datum
       FROM mandanten m
       LEFT JOIN tageslauf_stand s ON s.mandant_id = m.id
       WHERE m.status = 'aktiv'
       ORDER BY COALESCE(s.datum, ''), m.id`
    )
    .all<{ id: string; zeitzone: string | null; datum: string | null }>()
  const offen: TageslaufTeam[] = []
  for (const r of results ?? []) {
    const zeitzone = gueltigeZeitzone(r.zeitzone)
    const { datum, stunde } = ortszeit(now, zeitzone)
    if (stunde < TAGESLAUF_AB_STUNDE || r.datum === datum) continue
    offen.push({ id: r.id, zeitzone, heute: datum })
    if (offen.length >= limit) break
  }
  return offen
}

/**
 * Vor der Arbeit setzen: ein Team läuft höchstens einmal je Kalendertag, auch wenn es scheitert
 * (Fehler landen im Log; der nächste Tag versucht es wieder).
 */
export async function markiereTageslauf(db: D1Database, mandantId: string, datum: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO tageslauf_stand (mandant_id, datum) VALUES (?, ?)
       ON CONFLICT(mandant_id) DO UPDATE SET datum = excluded.datum, aktualisiert_am = datetime('now')`
    )
    .bind(mandantId, datum)
    .run()
}

export function istPlattformLauf(scheduledTime: number | Date): boolean {
  return new Date(scheduledTime).getUTCHours() === PLATTFORM_UTC_STUNDE
}
