/**
 * Benutzer, Einladungen und Berechtigungen
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { UserPushSettings } from '../push-settings'
import { DEFAULT_REISE_GPS_MODE, parseReiseGpsMode, type ReiseGpsMode } from '../reise-gps-settings'
import type { Einladung, User, UserRole } from './types'
import type { InvitableRole } from '../user-roles'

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
  urlaubId: string
): Promise<void> {
  try {
    await db
      .prepare(
        `UPDATE urlaube SET push_verbrauch_endstand_sent = 1, updated_at = datetime('now') WHERE id = ?`
      )
      .bind(urlaubId)
      .run()
  } catch (error) {
    console.error('Error markVerbrauchEndstandPushSent:', error)
  }
}

export async function isVerbrauchEndstandPushSent(
  db: D1Database,
  urlaubId: string
): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        `SELECT COALESCE(push_verbrauch_endstand_sent, 0) AS sent FROM urlaube WHERE id = ?`
      )
      .bind(urlaubId)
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

/** Alle User (für Admin: Passwort zurücksetzen, etc.) */
export async function getUsers(
  db: D1Database
): Promise<Array<{ id: string; email: string; role: UserRole; mitreisender_id: string | null; mitreisender_name?: string | null }>> {
  try {
    const result = await db
      .prepare(
        'SELECT u.id, u.email, u.role, u.mitreisender_id, m.name as mitreisender_name FROM users u LEFT JOIN mitreisende m ON u.mitreisender_id = m.id ORDER BY u.email'
      )
      .all<{ id: string; email: string; role: string; mitreisender_id: string | null; mitreisender_name: string | null }>()
    return (result.results || []).map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role as UserRole,
      mitreisender_id: r.mitreisender_id,
      mitreisender_name: r.mitreisender_name ?? null
    }))
  } catch (error) {
    console.error('Error fetching users:', error)
    return []
  }
}

export async function createUser(
  db: D1Database,
  email: string,
  passwordHash: string,
  role: UserRole,
  mitreisenderId: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    await db
      .prepare(
        'INSERT INTO users (id, email, password_hash, role, mitreisender_id) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(id, email.toLowerCase().trim(), passwordHash, role, mitreisenderId)
      .run()
    return id
  } catch (error) {
    console.error('Error creating user:', error)
    return null
  }
}

export async function updateUserRole(
  db: D1Database,
  userId: string,
  role: UserRole
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE users SET role = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(role, userId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating user role:', error)
    return false
  }
}

export async function updateUserMitreisender(
  db: D1Database,
  userId: string,
  mitreisenderId: string | null
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE users SET mitreisender_id = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(mitreisenderId, userId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating user mitreisender:', error)
    return false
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

export async function updateMitreisenderUserId(
  db: D1Database,
  mitreisenderId: string,
  userId: string | null
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE mitreisende SET user_id = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(userId, mitreisenderId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating mitreisender user_id:', error)
    return false
  }
}

// --- Auth: Einladungen ---

export async function getInvitationByToken(
  db: D1Database,
  token: string
): Promise<(Einladung & { mitreisender_name: string }) | null> {
  const row = await db
    .prepare(
      `SELECT e.*, m.name as mitreisender_name 
       FROM einladungen e 
       JOIN mitreisende m ON e.mitreisender_id = m.id 
       WHERE e.token = ? AND e.angenommen_am IS NULL`
    )
    .bind(token)
    .first<Einladung & { mitreisender_name: string }>()
  return row
}

export async function createInvitation(
  db: D1Database,
  mitreisenderId: string,
  role: InvitableRole,
  createdByUserId: string
): Promise<{ id: string; token: string } | null> {
  try {
    const id = crypto.randomUUID()
    const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '')
    await db
      .prepare(
        'INSERT INTO einladungen (id, token, mitreisender_id, role, erstellt_von) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(id, token, mitreisenderId, role, createdByUserId)
      .run()
    return { id, token }
  } catch (error) {
    console.error('Error creating invitation:', error)
    return null
  }
}

export async function acceptInvitation(
  db: D1Database,
  invitationId: string
): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE einladungen SET angenommen_am = datetime(\'now\') WHERE id = ?'
      )
      .bind(invitationId)
      .run()
    return true
  } catch (error) {
    console.error('Error accepting invitation:', error)
    return false
  }
}

// --- Auth: Mitreisende Berechtigungen ---

export async function getMitreisendeBerechtigungen(
  db: D1Database,
  mitreisenderId: string
): Promise<string[]> {
  const rows = await db
    .prepare('SELECT berechtigung FROM mitreisende_berechtigungen WHERE mitreisender_id = ?')
    .bind(mitreisenderId)
    .all<{ berechtigung: string }>()
  return (rows.results || []).map(r => r.berechtigung)
}

export async function setMitreisendeBerechtigungen(
  db: D1Database,
  mitreisenderId: string,
  berechtigungen: string[]
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM mitreisende_berechtigungen WHERE mitreisender_id = ?')
      .bind(mitreisenderId)
      .run()
    for (const b of berechtigungen) {
      await db
        .prepare(
          'INSERT INTO mitreisende_berechtigungen (mitreisender_id, berechtigung) VALUES (?, ?)'
        )
        .bind(mitreisenderId, b)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error setting mitreisende berechtigungen:', error)
    return false
  }
}
