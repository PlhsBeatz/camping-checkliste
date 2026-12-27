/**
 * Benutzer, Einladungen und Berechtigungen
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { UserPushSettings } from '../push-settings'
import { DEFAULT_REISE_GPS_MODE, parseReiseGpsMode, type ReiseGpsMode } from '../reise-gps-settings'
import type { Einladung, User } from './types'
import type { InvitableRole } from '../user-roles'
import {
  invitableRoleFromLegacy,
  toLegacyInvitableRole,
} from '../mandanten/legacy-rollen'

// --- Auth: Users ---

export async function getUserByEmail(db: D1Database, email: string): Promise<User | null> {
  const row = await db
    .prepare('SELECT * FROM users WHERE email = ?')
    .bind(email.toLowerCase().trim())
    .first<User>()
  return row
}

export async function getUserById(db: D1Database, id: string): Promise<User | null> {
  const row = await db
    .prepare('SELECT * FROM users WHERE id = ?')
    .bind(id)
    .first<User>()
  return row
}

/** Heimatadresse und Koordinaten für den eingeloggten User aktualisieren */
export async function updateUserHomeLocation(
  db: D1Database,
  userId: string,
  data: { heimat_adresse: string | null; heimat_lat: number | null; heimat_lng: number | null }
): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE users SET heimat_adresse = ?, heimat_lat = ?, heimat_lng = ?, updated_at = datetime(\'now\') WHERE id = ?'
      )
      .bind(data.heimat_adresse, data.heimat_lat, data.heimat_lng, userId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating user home location:', error)
    return false
  }
}

function mapPushSettingsRow(row: {
  push_notifications_enabled: number
  push_rastplatz_nearby: number
  push_optimierung_faelligkeit?: number | null
  push_wartung_faellig?: number | null
  push_restzahlung?: number | null
  push_verbrauch_endstand?: number | null
  push_feedback?: number | null
  push_feedback_mode?: string | null
  sub_count: number
}): UserPushSettings & { browserSubscribed: boolean } {
  const mode = row.push_feedback_mode === 'all' ? 'all' : 'done'
  return {
    enabled: row.push_notifications_enabled === 1,
    rastplatzNearby: row.push_rastplatz_nearby !== 0,
    optimierungFaelligkeit: (row.push_optimierung_faelligkeit ?? 1) !== 0,
    wartungFaelligkeit: (row.push_wartung_faellig ?? 1) !== 0,
    restzahlungFaelligkeit: (row.push_restzahlung ?? 1) !== 0,
    verbrauchEndstand: (row.push_verbrauch_endstand ?? 1) !== 0,
    feedbackMeldungen: (row.push_feedback ?? 0) === 1,
    feedbackNotifyMode: mode,
    browserSubscribed: (row.sub_count ?? 0) > 0,
  }
}

export async function getUserPushSettings(
  db: D1Database,
  userId: string
): Promise<(UserPushSettings & { browserSubscribed: boolean }) | null> {
  try {
    try {
      const row = await db
        .prepare(
          `SELECT push_notifications_enabled, push_rastplatz_nearby,
            COALESCE(push_optimierung_faelligkeit, 1) AS push_optimierung_faelligkeit,
            COALESCE(push_wartung_faellig, 1) AS push_wartung_faellig,
            COALESCE(push_restzahlung, 1) AS push_restzahlung,
            COALESCE(push_verbrauch_endstand, 1) AS push_verbrauch_endstand,
            COALESCE(push_feedback, 0) AS push_feedback,
            COALESCE(push_feedback_mode, 'done') AS push_feedback_mode,
            (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
           FROM users WHERE id = ?`
        )
        .bind(userId)
        .first<{
          push_notifications_enabled: number
          push_rastplatz_nearby: number
          push_optimierung_faelligkeit: number
          push_wartung_faellig: number
          push_restzahlung: number
          push_verbrauch_endstand: number
          push_feedback: number
          push_feedback_mode: string
          sub_count: number
        }>()
      if (!row) return null
      return mapPushSettingsRow(row)
    } catch {
      try {
        const row = await db
          .prepare(
            `SELECT push_notifications_enabled, push_rastplatz_nearby,
              COALESCE(push_optimierung_faelligkeit, 1) AS push_optimierung_faelligkeit,
              COALESCE(push_wartung_faellig, 1) AS push_wartung_faellig,
              COALESCE(push_restzahlung, 1) AS push_restzahlung,
              COALESCE(push_verbrauch_endstand, 1) AS push_verbrauch_endstand,
              (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
             FROM users WHERE id = ?`
          )
          .bind(userId)
          .first<{
            push_notifications_enabled: number
            push_rastplatz_nearby: number
            push_optimierung_faelligkeit: number
            push_wartung_faellig: number
            push_restzahlung: number
            push_verbrauch_endstand: number
            sub_count: number
          }>()
        if (!row) return null
        return mapPushSettingsRow(row)
      } catch {
        try {
          const row = await db
            .prepare(
              `SELECT push_notifications_enabled, push_rastplatz_nearby,
                COALESCE(push_optimierung_faelligkeit, 1) AS push_optimierung_faelligkeit,
                COALESCE(push_wartung_faellig, 1) AS push_wartung_faellig,
                COALESCE(push_restzahlung, 1) AS push_restzahlung,
                (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
               FROM users WHERE id = ?`
            )
            .bind(userId)
            .first<{
              push_notifications_enabled: number
              push_rastplatz_nearby: number
              push_optimierung_faelligkeit: number
              push_wartung_faellig: number
              push_restzahlung: number
              sub_count: number
            }>()
          if (!row) return null
          return mapPushSettingsRow(row)
        } catch {
          try {
            const row = await db
              .prepare(
                `SELECT push_notifications_enabled, push_rastplatz_nearby,
                  COALESCE(push_optimierung_faelligkeit, 1) AS push_optimierung_faelligkeit,
                  (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
                 FROM users WHERE id = ?`
              )
              .bind(userId)
              .first<{
                push_notifications_enabled: number
                push_rastplatz_nearby: number
                push_optimierung_faelligkeit: number
                sub_count: number
              }>()
            if (!row) return null
            return mapPushSettingsRow(row)
          } catch {
            // Migration 0039 noch nicht angewendet
            const row = await db
              .prepare(
                `SELECT push_notifications_enabled, push_rastplatz_nearby,
                  (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
                 FROM users WHERE id = ?`
              )
              .bind(userId)
              .first<{
                push_notifications_enabled: number
                push_rastplatz_nearby: number
                sub_count: number
              }>()
            if (!row) return null
            return mapPushSettingsRow(row)
          }
        }
      }
    }
  } catch (error) {
    console.error('Error fetching user push settings:', error)
    return null
  }
}

export async function updateUserPushSettings(
  db: D1Database,
  userId: string,
  settings: UserPushSettings
): Promise<boolean> {
  const mode = settings.feedbackNotifyMode === 'all' ? 'all' : 'done'
  try {
    try {
      await db
        .prepare(
          `UPDATE users SET
            push_notifications_enabled = ?,
            push_rastplatz_nearby = ?,
            push_optimierung_faelligkeit = ?,
            push_wartung_faellig = ?,
            push_restzahlung = ?,
            push_verbrauch_endstand = ?,
            push_feedback = ?,
            push_feedback_mode = ?,
            updated_at = datetime('now')
           WHERE id = ?`
        )
        .bind(
          settings.enabled ? 1 : 0,
          settings.rastplatzNearby ? 1 : 0,
          settings.optimierungFaelligkeit ? 1 : 0,
          settings.wartungFaelligkeit ? 1 : 0,
          settings.restzahlungFaelligkeit ? 1 : 0,
          settings.verbrauchEndstand ? 1 : 0,
          settings.feedbackMeldungen ? 1 : 0,
          mode,
          userId
        )
        .run()
      return true
    } catch {
      try {
        await db
          .prepare(
            `UPDATE users SET
              push_notifications_enabled = ?,
              push_rastplatz_nearby = ?,
              push_optimierung_faelligkeit = ?,
              push_wartung_faellig = ?,
              push_restzahlung = ?,
              push_verbrauch_endstand = ?,
              updated_at = datetime('now')
             WHERE id = ?`
          )
          .bind(
            settings.enabled ? 1 : 0,
            settings.rastplatzNearby ? 1 : 0,
            settings.optimierungFaelligkeit ? 1 : 0,
            settings.wartungFaelligkeit ? 1 : 0,
            settings.restzahlungFaelligkeit ? 1 : 0,
            settings.verbrauchEndstand ? 1 : 0,
            userId
          )
          .run()
        return true
      } catch {
        try {
          await db
            .prepare(
              `UPDATE users SET
                push_notifications_enabled = ?,
                push_rastplatz_nearby = ?,
                push_optimierung_faelligkeit = ?,
                push_wartung_faellig = ?,
                push_restzahlung = ?,
                updated_at = datetime('now')
               WHERE id = ?`
            )
            .bind(
              settings.enabled ? 1 : 0,
              settings.rastplatzNearby ? 1 : 0,
              settings.optimierungFaelligkeit ? 1 : 0,
              settings.wartungFaelligkeit ? 1 : 0,
              settings.restzahlungFaelligkeit ? 1 : 0,
              userId
            )
            .run()
          return true
        } catch {
          try {
            await db
              .prepare(
                `UPDATE users SET
                  push_notifications_enabled = ?,
                  push_rastplatz_nearby = ?,
                  push_optimierung_faelligkeit = ?,
                  updated_at = datetime('now')
                 WHERE id = ?`
              )
              .bind(
                settings.enabled ? 1 : 0,
                settings.rastplatzNearby ? 1 : 0,
                settings.optimierungFaelligkeit ? 1 : 0,
                userId
              )
              .run()
            return true
          } catch {
            // Migration 0039 noch nicht angewendet – ohne Optimierungs-Spalte speichern
            await db
              .prepare(
                `UPDATE users SET
                  push_notifications_enabled = ?,
                  push_rastplatz_nearby = ?,
                  updated_at = datetime('now')
                 WHERE id = ?`
              )
              .bind(settings.enabled ? 1 : 0, settings.rastplatzNearby ? 1 : 0, userId)
              .run()
            return true
          }
        }
      }
    }
  } catch (error) {
    console.error('Error updating user push settings:', error)
    return false
  }
}

export async function markVerbrauchEndstandPushSent(
  db: D1Database,
  mandantId: string,
  urlaubId: string
): Promise<void> {
  try {
    await db
      .prepare(
        `UPDATE urlaube SET push_verbrauch_endstand_sent = 1, updated_at = datetime('now')
         WHERE id = ? AND mandant_id = ?`
      )
      .bind(urlaubId, mandantId)
      .run()
  } catch (error) {
    console.error('Error markVerbrauchEndstandPushSent:', error)
  }
}

export async function isVerbrauchEndstandPushSent(
  db: D1Database,
  mandantId: string,
  urlaubId: string
): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        `SELECT COALESCE(push_verbrauch_endstand_sent, 0) AS sent FROM urlaube WHERE id = ? AND mandant_id = ?`
      )
      .bind(urlaubId, mandantId)
      .first<{ sent: number }>()
    return (row?.sent ?? 0) !== 0
  } catch {
    return false
  }
}

export async function getUserReiseGpsMode(
  db: D1Database,
  userId: string
): Promise<ReiseGpsMode | null> {
  try {
    const row = await db
      .prepare('SELECT reise_gps_mode FROM users WHERE id = ?')
      .bind(userId)
      .first<{ reise_gps_mode: string | null }>()
    if (!row) return null
    return parseReiseGpsMode(row.reise_gps_mode ?? DEFAULT_REISE_GPS_MODE)
  } catch (error) {
    console.error('Error fetching user reise gps mode:', error)
    return null
  }
}

export async function updateUserReiseGpsMode(
  db: D1Database,
  userId: string,
  mode: ReiseGpsMode
): Promise<boolean> {
  try {
    await db
      .prepare(
        `UPDATE users SET reise_gps_mode = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .bind(mode, userId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating user reise gps mode:', error)
    return false
  }
}

export async function getUsersCount(db: D1Database): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) as c FROM users').first<{ c: number }>()
  return r?.c ?? 0
}

/**
 * Konto anlegen – Rolle und Mitreisender kommen über `addMitgliedschaft` je Team.
 * `users.role` ist eine Altspalte (NOT NULL mit CHECK, #403): nur noch ein fester Platzhalter.
 */
export async function createUser(db: D1Database, email: string, passwordHash: string): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    await db
      .prepare(`INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, 'standard')`)
      .bind(id, email.toLowerCase().trim(), passwordHash)
      .run()
    return id
  } catch (error) {
    console.error('Error creating user:', error)
    return null
  }
}

export async function updateUserPassword(
  db: D1Database,
  userId: string,
  passwordHash: string,
  setMustChangePassword?: boolean
): Promise<boolean> {
  try {
    if (setMustChangePassword === true) {
      await db
        .prepare(
          'UPDATE users SET password_hash = ?, password_reset_token = NULL, password_reset_expires = NULL, must_change_password = 1, updated_at = datetime(\'now\') WHERE id = ?'
        )
        .bind(passwordHash, userId)
        .run()
    } else {
      await db
        .prepare(
          'UPDATE users SET password_hash = ?, password_reset_token = NULL, password_reset_expires = NULL, updated_at = datetime(\'now\') WHERE id = ?'
        )
        .bind(passwordHash, userId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error updating user password:', error)
    return false
  }
}

/** must_change_password zurücksetzen (nach eigener Passwortänderung) */
export async function clearUserMustChangePassword(
  db: D1Database,
  userId: string
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE users SET must_change_password = 0, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(userId)
      .run()
    return true
  } catch (error) {
    console.error('Error clearing must_change_password:', error)
    return false
  }
}

// --- Auth: Einladungen ---

/**
 * Offene Einladung zum Token. Bewusst ohne aktives Team: Der Eingeladene hat noch keins, das Token ist
 * das Geheimnis. Die Einladung trägt ihr Team (`mandant_id`), der Mitreisende muss dazu gehören.
 */
/** Gültigkeit einer Einladung ab Erstellung (Sicherheitsreview #417) */
export const EINLADUNG_GUELTIG_TAGE = 14

/** SQL-Bedingung: Einladung `e` noch nicht abgelaufen (ohne `ablauf`: ab `eingeladen_am` gerechnet) */
export const EINLADUNG_GUELTIG_SQL = `COALESCE(e.ablauf, datetime(e.eingeladen_am, '+${EINLADUNG_GUELTIG_TAGE} days')) > datetime('now')`

export async function getInvitationByToken(
  db: D1Database,
  token: string
): Promise<(Einladung & { mitreisender_name: string; team_name: string }) | null> {
  const row = await db
    .prepare(
      `SELECT e.*, m.name as mitreisender_name, t.name as team_name
       FROM einladungen e 
       JOIN mitreisende m ON e.mitreisender_id = m.id AND m.mandant_id = e.mandant_id
       JOIN mandanten t ON t.id = e.mandant_id AND t.status = 'aktiv'
       WHERE e.token = ? AND e.angenommen_am IS NULL AND ${EINLADUNG_GUELTIG_SQL}`
    )
    .bind(token)
    .first<
      Omit<Einladung, 'role'> & { role: string; als_inhaber?: number | null; mitreisender_name: string; team_name: string }
    >()
  if (!row) return null
  // einladungen.role speichert noch die Altwerte 'admin'/'standard' (CHECK in der Tabelle);
  // Inhaber-Einladungen des Betreibers tragen `als_inhaber` (#410)
  const { als_inhaber, ...rest } = row
  return { ...rest, role: als_inhaber === 1 ? 'owner' : invitableRoleFromLegacy(row.role) }
}

export async function createInvitation(
  db: D1Database,
  mandantId: string,
  mitreisenderId: string,
  role: InvitableRole,
  createdByUserId: string
): Promise<{ id: string; token: string } | null> {
  try {
    const id = crypto.randomUUID()
    const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '')
    // Nur für Mitreisende des Teams
    const r = await db
      .prepare(
        `INSERT INTO einladungen (id, token, mandant_id, mitreisender_id, role, erstellt_von, ablauf)
         SELECT ?, ?, m.mandant_id, m.id, ?, ?, datetime('now', '+${EINLADUNG_GUELTIG_TAGE} days')
         FROM mitreisende m WHERE m.id = ? AND m.mandant_id = ?`
      )
      .bind(id, token, toLegacyInvitableRole(role), createdByUserId, mitreisenderId, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0 ? { id, token } : null
  } catch (error) {
    console.error('Error creating invitation:', error)
    return null
  }
}

/**
 * Einladung atomar als angenommen markieren: `false`, wenn sie inzwischen (z. B. durch eine
 * gleichzeitige Anfrage mit demselben Token) schon angenommen wurde.
 */
export async function acceptInvitation(
  db: D1Database,
  mandantId: string,
  invitationId: string
): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE einladungen AS e SET angenommen_am = datetime('now')
       WHERE e.id = ? AND e.mandant_id = ? AND e.angenommen_am IS NULL AND ${EINLADUNG_GUELTIG_SQL}`
    )
    .bind(invitationId, mandantId)
    .run()
  return (r.meta?.changes ?? 0) > 0
}

/**
 * Konto wieder entfernen, das bei der Annahme einer Einladung gerade angelegt wurde, wenn die Einladung
 * danach doch nicht beansprucht werden konnte (gleichzeitige Annahme, Ablauf). Nur ohne Mitgliedschaft.
 */
export async function loescheKontoOhneMitgliedschaft(db: D1Database, userId: string): Promise<void> {
  await db
    // Bewusst teamübergreifend: Mitgliedschaft in irgendeinem Team (beliebige mandant_id) verhindert das Löschen
    .prepare(
      `DELETE FROM users WHERE id = ?
         AND NOT EXISTS (SELECT 1 FROM mandant_mitglieder mm WHERE mm.user_id = ? AND mm.mandant_id IS NOT NULL)`
    )
    .bind(userId, userId)
    .run()
}

// --- Auth: Mitreisende Berechtigungen ---

export async function getMitreisendeBerechtigungen(
  db: D1Database,
  mandantId: string,
  mitreisenderId: string
): Promise<string[]> {
  const rows = await db
    .prepare('SELECT berechtigung FROM mitreisende_berechtigungen WHERE mitreisender_id = ? AND mandant_id = ?')
    .bind(mitreisenderId, mandantId)
    .all<{ berechtigung: string }>()
  return (rows.results || []).map(r => r.berechtigung)
}

/** Rechte eines Mitreisenden des Teams; `null`, wenn er nicht zum Team gehört (eine Abfrage, #416) */
export async function getMitreisendeBerechtigungenImTeam(
  db: D1Database,
  mandantId: string,
  mitreisenderId: string
): Promise<string[] | null> {
  const rows = await db
    .prepare(
      `SELECT b.berechtigung
       FROM mitreisende m
       LEFT JOIN mitreisende_berechtigungen b ON b.mitreisender_id = m.id AND b.mandant_id = m.mandant_id
       WHERE m.id = ? AND m.mandant_id = ?`
    )
    .bind(mitreisenderId, mandantId)
    .all<{ berechtigung: string | null }>()
  const zeilen = rows.results || []
  if (zeilen.length === 0) return null
  return zeilen.map((r) => r.berechtigung).filter((b): b is string => b !== null)
}

/** Ersetzt die Rechte eines Mitreisenden des Teams; `null`, wenn er nicht zum Team gehört */
export async function setMitreisendeBerechtigungen(
  db: D1Database,
  mandantId: string,
  mitreisenderId: string,
  berechtigungen: string[]
): Promise<boolean | null> {
  try {
    const mitreisender = await db
      .prepare('SELECT id FROM mitreisende WHERE id = ? AND mandant_id = ?')
      .bind(mitreisenderId, mandantId)
      .first<{ id: string }>()
    if (!mitreisender) return null
    await db.batch([
      db
        .prepare('DELETE FROM mitreisende_berechtigungen WHERE mitreisender_id = ? AND mandant_id = ?')
        .bind(mitreisenderId, mandantId),
      ...[...new Set(berechtigungen)].map((b) =>
        db
          .prepare('INSERT INTO mitreisende_berechtigungen (mitreisender_id, berechtigung, mandant_id) VALUES (?, ?, ?)')
          .bind(mitreisenderId, b, mandantId)
      ),
    ])
    return true
  } catch (error) {
    console.error('Error setting mitreisende berechtigungen:', error)
    return false
  }
}
