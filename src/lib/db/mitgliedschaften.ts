/**
 * Mitgliedschaften: Benutzer ↔ Team (Mandant) mit Rolle und Mitreisendem (#402).
 *
 * Ohne Next-Abhängigkeiten – auch in `worker.ts` (Packlisten-WebSocket) nutzbar.
 * Einzige Quelle für Rolle und Mitreisenden je Team. Die Altspalten `users.role`, `users.mitreisender_id`
 * und `mitreisende.user_id` werden nicht mehr gelesen oder geschrieben (#403) – nur
 * `ergaenzeFehlendeMitgliedschaften` liest sie aus Backups von 1.x.

 */

import type { D1Database } from '@cloudflare/workers-types'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'
import { normalizeUserRole } from '@/lib/mandanten/legacy-rollen'
import { istModul, type Modul } from '@/lib/module'
import type { UserRole } from '@/lib/user-roles'

export type MandantStatus = 'aktiv' | 'gesperrt' | 'loeschung_angefordert'

/** Aktives Team einer Anfrage – in `withAuth` als `tenant` verfügbar */
export interface MandantKontext {
  id: string
  name: string
  status: MandantStatus
  zeitzone: string
  waehrung: string
  sprache: string
  /** Letzter Tag mit Aktivität (UTC, YYYY-MM-DD) – für die Betriebsübersicht (#410) */
  zuletztAktiv?: string | null
  /** Eingeschaltete, nicht gesperrte Module (#255) – ohne Prüfung der Plattform-Schlüssel */
  module?: Modul[]
  /** Starter-Ausrüstung noch nicht angeboten bzw. weder übernommen noch übersprungen (#256) */
  onboardingOffen?: boolean
}

export interface Mitgliedschaft {
  mandantId: string
  rolle: UserRole
  mitreisenderId: string | null
  mandant: MandantKontext
}

/** Benutzerzeile mit der Mitgliedschaft im aktiven Team (`null`-Felder: keine Mitgliedschaft) */
export interface BenutzerMitMitgliedschaft {
  id: string
  email: string
  token_version?: number | null
  must_change_password?: number | null
  /** Betreiber der Installation (#410) – unabhängig von jedem Team */
  ist_betreiber?: boolean
  /** Eigene Sprache (`users.sprache`, #414) – `null` = Sprache des Teams */
  sprache?: string | null
  mitgliedschaft: Mitgliedschaft | null
}

interface Zeile {
  id: string
  email: string
  token_version: number | null
  must_change_password: number | null
  ist_betreiber: number | null
  sprache?: string | null
  mm_mandant_id: string | null
  mm_rolle: string | null
  mm_mitreisender_id: string | null
  m_name: string | null
  m_status: MandantStatus | null
  m_zeitzone: string | null
  m_waehrung: string | null
  m_sprache: string | null
  m_zuletzt_aktiv?: string | null
  m_module?: string | null
  m_onboarding_erledigt_am?: string | null
}

/**
 * Benutzer samt Mitgliedschaft im gewünschten Team – in **einer** D1-Abfrage.
 * Ist der Benutzer dort nicht (mehr) Mitglied oder fehlt `mandantId` (Anmeldung, Alt-Token), gilt das
 * zuletzt genutzte Team (`users.letzter_mandant_id`, #405), sonst die älteste aktive Mitgliedschaft. `null`, wenn es den Benutzer nicht gibt.
 */
export async function getBenutzerMitMitgliedschaft(
  db: D1Database,
  userId: string,
  mandantId?: string | null
): Promise<BenutzerMitMitgliedschaft | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.token_version, u.must_change_password, u.ist_betreiber, u.sprache,
              mm.mandant_id AS mm_mandant_id, mm.rolle AS mm_rolle, mm.mitreisender_id AS mm_mitreisender_id,
              m.name AS m_name, m.status AS m_status, m.zeitzone AS m_zeitzone,
              m.waehrung AS m_waehrung, m.sprache AS m_sprache, m.zuletzt_aktiv AS m_zuletzt_aktiv,
              m.onboarding_erledigt_am AS m_onboarding_erledigt_am,
              (SELECT group_concat(mo.modul) FROM mandant_module mo
                WHERE mo.mandant_id = mm.mandant_id AND mo.aktiv = 1 AND mo.gesperrt = 0) AS m_module
       FROM users u
       LEFT JOIN mandant_mitglieder mm ON mm.user_id = u.id
       LEFT JOIN mandanten m ON m.id = mm.mandant_id
       WHERE u.id = ?
       ORDER BY CASE WHEN mm.mandant_id = ? THEN 0
                     WHEN mm.mandant_id = u.letzter_mandant_id AND m.status = 'aktiv' THEN 1
                     WHEN m.status = 'aktiv' THEN 2
                     ELSE 3 END,
                mm.erstellt_am, mm.mandant_id
       LIMIT 1`
    )
    .bind(userId, mandantId ?? '')
    .first<Zeile>()
  if (!row) return null
  return {
    id: row.id,
    email: row.email,
    token_version: row.token_version,
    must_change_password: row.must_change_password,
    ist_betreiber: row.ist_betreiber === 1,
    sprache: row.sprache ?? null,
    mitgliedschaft: zeileZuMitgliedschaft(row),
  }
}

function zeileZuMitgliedschaft(row: Zeile): Mitgliedschaft | null {
  const rolle = normalizeUserRole(row.mm_rolle)
  if (!row.mm_mandant_id || !rolle || !row.m_status) return null
  return {
    mandantId: row.mm_mandant_id,
    rolle,
    mitreisenderId: row.mm_mitreisender_id,
    mandant: {
      id: row.mm_mandant_id,
      name: row.m_name ?? '',
      status: row.m_status,
      zeitzone: row.m_zeitzone ?? 'Europe/Berlin',
      waehrung: row.m_waehrung ?? 'EUR',
      sprache: row.m_sprache ?? 'de',
      zuletztAktiv: row.m_zuletzt_aktiv ?? null,
      module: (row.m_module ?? '').split(',').filter(istModul),
      onboardingOffen: row.m_onboarding_erledigt_am === null,
    },
  }
}

/** Ein Team des Benutzers – für den Teamwechsler (#405) */
export interface EigeneMitgliedschaft {
  mandantId: string
  name: string
  status: MandantStatus
  rolle: UserRole
}

/** Alle Teams des Benutzers, nach Name sortiert (Teamwechsler, #405) */
export async function listEigeneMitgliedschaften(db: D1Database, userId: string): Promise<EigeneMitgliedschaft[]> {
  const res = await db
    .prepare(
      `SELECT mm.mandant_id, mm.rolle, m.name, m.status
       FROM mandant_mitglieder mm
       JOIN mandanten m ON m.id = mm.mandant_id
       WHERE mm.user_id = ?
       ORDER BY m.name COLLATE NOCASE, m.id`
    )
    .bind(userId)
    .all<{ mandant_id: string; rolle: string; name: string; status: MandantStatus }>()
  return (res.results ?? []).flatMap((r) => {
    const rolle = normalizeUserRole(r.rolle)
    return rolle ? [{ mandantId: r.mandant_id, name: r.name, status: r.status, rolle }] : []
  })
}

/** Zuletzt genutztes Team merken – öffnet die nächste Anmeldung (#405) */
export async function setLetzterMandant(db: D1Database, userId: string, mandantId: string): Promise<void> {
  await db.prepare('UPDATE users SET letzter_mandant_id = ? WHERE id = ?').bind(mandantId, userId).run()
}

/** Mitglieder eines Teams (Benutzerverwaltung) */
export async function listMitglieder(
  db: D1Database,
  mandantId: string
): Promise<
  Array<{ id: string; email: string; role: UserRole; mitreisender_id: string | null; mitreisender_name: string | null }>
> {
  const result = await db
    .prepare(
      `SELECT u.id, u.email, mm.rolle, mm.mitreisender_id, mr.name AS mitreisender_name
       FROM mandant_mitglieder mm
       JOIN users u ON u.id = mm.user_id
       LEFT JOIN mitreisende mr ON mr.id = mm.mitreisender_id AND mr.mandant_id = mm.mandant_id
       WHERE mm.mandant_id = ?
       ORDER BY u.email`
    )
    .bind(mandantId)
    .all<{ id: string; email: string; rolle: string; mitreisender_id: string | null; mitreisender_name: string | null }>()
  return (result.results ?? []).flatMap((r) => {
    const role = normalizeUserRole(r.rolle)
    return role
      ? [{ id: r.id, email: r.email, role, mitreisender_id: r.mitreisender_id, mitreisender_name: r.mitreisender_name }]
      : []
  })
}

/** Rolle eines Benutzers im Team; `null` = kein Mitglied */
export async function getMitgliedRolle(
  db: D1Database,
  mandantId: string,
  userId: string
): Promise<UserRole | null> {
  const row = await db
    .prepare('SELECT rolle FROM mandant_mitglieder WHERE mandant_id = ? AND user_id = ?')
    .bind(mandantId, userId)
    .first<{ rolle: string }>()
  return row ? normalizeUserRole(row.rolle) : null
}

/** Ist der Mitreisende im Team schon mit einem Benutzer verknüpft? */
export async function isMitreisenderVerknuepft(
  db: D1Database,
  mandantId: string,
  mitreisenderId: string
): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM mandant_mitglieder WHERE mandant_id = ? AND mitreisender_id = ?')
    .bind(mandantId, mitreisenderId)
    .first<{ x: number }>()
  return !!row
}

/** Neue Mitgliedschaft (Bootstrap, angenommene Einladung) */
export async function addMitgliedschaft(
  db: D1Database,
  input: { userId: string; mandantId: string; rolle: UserRole; mitreisenderId: string | null }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, mandant_id) DO UPDATE SET rolle = excluded.rolle, mitreisender_id = excluded.mitreisender_id`
    )
    .bind(input.userId, input.mandantId, input.rolle, input.mitreisenderId)
    .run()
}

/**
 * Neue Mitgliedschaft (Einladung, #405) – bestehende bleiben unverändert, damit eine Einladung nie
 * eine Rolle überschreibt. `false`: schon Mitglied oder Mitreisender inzwischen anders verknüpft.
 */
export async function addMitgliedschaftFallsNeu(
  db: D1Database,
  input: { userId: string; mandantId: string; rolle: UserRole; mitreisenderId: string | null }
): Promise<boolean> {
  const r = await db
    .prepare(
      `INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id) VALUES (?, ?, ?, ?)
       ON CONFLICT DO NOTHING`
    )
    .bind(input.userId, input.mandantId, input.rolle, input.mitreisenderId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

export type RollenwechselErgebnis = 'ok' | 'kein_mitglied' | 'letzter_inhaber'

/**
 * Rolle im Team ändern. Der letzte Inhaber eines Teams kann nicht herabgestuft werden –
 * geprüft in derselben Anweisung, damit zwei gleichzeitige Wechsel kein Team ohne Inhaber hinterlassen.
 */
export async function updateMitgliedRolle(
  db: D1Database,
  mandantId: string,
  userId: string,
  rolle: UserRole
): Promise<RollenwechselErgebnis> {
  const update = db
    .prepare(
      `UPDATE mandant_mitglieder SET rolle = ?
       WHERE mandant_id = ? AND user_id = ?
         AND (? = 'owner' OR rolle <> 'owner'
              OR (SELECT COUNT(*) FROM mandant_mitglieder WHERE mandant_id = ? AND rolle = 'owner') > 1)`
    )
    .bind(rolle, mandantId, userId, rolle, mandantId)
  const res = await update.run()
  if ((res.meta?.changes ?? 0) === 0) {
    const vorher = await getMitgliedRolle(db, mandantId, userId)
    return vorher ? 'letzter_inhaber' : 'kein_mitglied'
  }
  return 'ok'
}

export type EntfernenErgebnis = 'ok' | 'kein_mitglied' | 'letzter_inhaber'

/**
 * Mitglied aus dem Team entfernen (#405). Das Konto bleibt bestehen (ggf. Mitglied anderer Teams),
 * der verknüpfte Mitreisende bleibt im Team. Der letzte Inhaber kann nicht entfernt werden –
 * geprüft in derselben Anweisung.
 */
export async function removeMitglied(db: D1Database, mandantId: string, userId: string): Promise<EntfernenErgebnis> {
  const res = await db
    .prepare(
      `DELETE FROM mandant_mitglieder
       WHERE mandant_id = ?1 AND user_id = ?2
         AND (rolle <> 'owner'
              OR (SELECT COUNT(*) FROM mandant_mitglieder WHERE mandant_id = ?1 AND rolle = 'owner') > 1)`
    )
    .bind(mandantId, userId)
    .run()
  if ((res.meta?.changes ?? 0) > 0) return 'ok'
  return (await getMitgliedRolle(db, mandantId, userId)) ? 'letzter_inhaber' : 'kein_mitglied'
}

/** Ist der Benutzer (auch) Mitglied eines anderen Teams? – dann gehört sein Konto nicht diesem Team allein */
export async function hatMitgliedschaftAusserhalb(db: D1Database, mandantId: string, userId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM mandant_mitglieder WHERE user_id = ? AND mandant_id <> ? LIMIT 1')
    .bind(userId, mandantId)
    .first<{ x: number }>()
  return !!row
}

/** Benutzer im Team mit einem Mitreisenden verknüpfen (bzw. lösen mit `null`) */
export async function setMitgliedMitreisender(
  db: D1Database,
  mandantId: string,
  userId: string,
  mitreisenderId: string | null
): Promise<void> {
  await db
    .prepare('UPDATE mandant_mitglieder SET mitreisender_id = ? WHERE mandant_id = ? AND user_id = ?')
    .bind(mitreisenderId, mandantId, userId)
    .run()
}

/**
 * Benutzer aus einem 1.x-Backup (`userIds`) ohne jede Mitgliedschaft dem Bestands-Team zuordnen –
 * Rolle und Mitreisender aus den Alt-Spalten von `users`. Andere Konten ohne Team (z. B. nach dem
 * Löschen eines Teams) bleiben unberührt. Nötig nach dem Import eines Backups aus 1.x (ohne `mandant_mitglieder`),
 * sonst wären diese Konten ausgesperrt (403 `no_membership`). Ist der Mitreisende im Team schon
 * verknüpft, bleibt die neue Mitgliedschaft ohne Mitreisenden. Liefert die Zahl ergänzter Zeilen.
 */
export async function ergaenzeFehlendeMitgliedschaften(db: D1Database, userIds: string[]): Promise<number> {
  if (userIds.length === 0) return 0
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id)
       SELECT u.id, ?1,
              CASE u.role WHEN 'system_admin' THEN 'owner' WHEN 'admin' THEN 'admin' ELSE 'member' END,
              CASE WHEN u.mitreisender_id IS NULL
                     OR EXISTS (SELECT 1 FROM mandant_mitglieder x
                                WHERE x.mandant_id = ?1 AND x.mitreisender_id = u.mitreisender_id)
                     OR NOT EXISTS (SELECT 1 FROM mitreisende m WHERE m.id = u.mitreisender_id AND m.mandant_id = ?1)
                   THEN NULL ELSE u.mitreisender_id END
       FROM users u
       WHERE u.id IN (SELECT value FROM json_each(?2))
         AND NOT EXISTS (SELECT 1 FROM mandant_mitglieder mm WHERE mm.user_id = u.id)`
    )
    .bind(BESTAND_MANDANT_ID, JSON.stringify(userIds))
    .run()
  return res.meta?.changes ?? 0
}
