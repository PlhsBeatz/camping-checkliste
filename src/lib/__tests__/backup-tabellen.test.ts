import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, it } from 'vitest'
import { BACKUP_TABLE_ORDER, PK_PARTS, WARTUNG_TABLES } from '@/lib/data-backup/tables'
import { buildMergeUpsertSql, COMPOSITE_PRIMARY_KEY, importBackupBundle } from '@/lib/data-backup/import-bundle'
import { BACKUP_FORMAT_VERSION, type BackupBundle } from '@/lib/data-backup/types'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/**
 * Wächter für das Daten-Backup: Jede Tabelle aus dem Schema landet in der Sicherung –
 * sonst gehen ihre Zeilen bei Export/Import stillschweigend verloren (wie früher
 * `verbrauch_medien_ausruestung`). Neue Tabelle → in `src/lib/data-backup/tables.ts` aufnehmen
 * (BACKUP_TABLE_ORDER, PK_PARTS, passendes Preset) oder hier begründet ausnehmen.
 */
const NICHT_IM_BACKUP = new Set([
  'd1_migrations',
  // technische bzw. gerätebezogene Daten, nach einem Restore ohne Wert
  'push_subscriptions',
  'login_attempts',
  'feedback_submissions',
  'api_nutzung',
  'app_einstellungen',
  // Cursor des Tageslaufs (#408) – nach einem Restore läuft der Tag einfach erneut
  'tageslauf_stand',
  // Module und Kontingente (#255): Sperren und Grenzen setzt der Betreiber – ein Team-Restore darf sie
  // nicht überschreiben; die Plattform-Sicherung (D1-Export) enthält sie
  'mandant_module',
  'api_kontingente',
  // Rückgängig-Journal von Ausrüstungs-Importen – verweist auf den Stand vor dem Restore
  'ausruestung_importe',
  // Zwischenablage für „Rückgängig“ nach dem Löschen – ebenso
  'ausruestung_loeschungen',
  // Integrationen (Zugangstoken, Webhooks, Kalender-Token und deren Caches): bisher nicht gesichert;
  // ob sie ins Backup gehören, ist eine offene Produktentscheidung – bis dahin bewusst draußen
  'integration_tokens',
  'integration_webhooks',
  'integration_webhook_deliveries',
  'integration_vacation_state',
  'integration_ical_cache',
  'integration_calendar_token',
])

let db: DatabaseSync

function alle<T>(sql: string): T[] {
  return db.prepare(sql).all() as T[]
}

function schemaTabellen(): string[] {
  return alle<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
  ).map((t) => t.name)
}

beforeAll(() => {
  db = schemaDb()
})

describe('Daten-Backup: Tabellenlisten', () => {
  it('sichert jede Tabelle aus dem Schema (außer bewusst ausgenommenen)', () => {
    const fehlend = schemaTabellen().filter((t) => !NICHT_IM_BACKUP.has(t) && !BACKUP_TABLE_ORDER.includes(t))
    expect(fehlend).toEqual([])
  })

  it('kennt nur Tabellen, die es im Schema gibt', () => {
    const tabellen = new Set(schemaTabellen())
    expect(BACKUP_TABLE_ORDER.filter((t) => !tabellen.has(t))).toEqual([])
    expect([...NICHT_IM_BACKUP].filter((t) => !tabellen.has(t))).toEqual([])
  })

  it('PK_PARTS entspricht dem Primärschlüssel jeder Tabelle', () => {
    const abweichend = BACKUP_TABLE_ORDER.flatMap((t) => {
      const pk = alle<{ name: string; pk: number }>(`PRAGMA table_info('${t}')`)
        .filter((c) => c.pk > 0)
        .sort((a, b) => a.pk - b.pk)
        .map((c) => c.name)
      return JSON.stringify(PK_PARTS[t] ?? null) === JSON.stringify(pk) ? [] : [{ t, erwartet: pk, ist: PK_PARTS[t] }]
    })
    expect(abweichend).toEqual([])
  })

  it('Reihenfolge: Eltern-Tabelle vor Kind-Tabelle', () => {
    const verstoesse = BACKUP_TABLE_ORDER.flatMap((t, i) =>
      alle<{ table: string }>(`PRAGMA foreign_key_list('${t}')`)
        .map((fk) => fk.table)
        .filter((eltern) => eltern !== t && BACKUP_TABLE_ORDER.indexOf(eltern) > i)
        .map((eltern) => `${eltern} → ${t}`)
    )
    expect(verstoesse).toEqual([])
  })

  it('Medium-Zuordnungen gehören zum Preset Wartung & Verbrauch', () => {
    expect(WARTUNG_TABLES.has('verbrauch_medien_ausruestung')).toBe(true)
  })
})

describe('Daten-Backup: Import mit zusammengesetztem Schlüssel', () => {
  it('führt jede Tabelle ohne id-Schlüssel per UPSERT zusammen statt INSERT OR REPLACE', () => {
    expect(COMPOSITE_PRIMARY_KEY.verbrauch_medien_ausruestung).toEqual(['medium_id', 'equipment_id'])
    expect(COMPOSITE_PRIMARY_KEY.mandant_mitglieder).toEqual(['user_id', 'mandant_id'])
    const ohneUpsert = BACKUP_TABLE_ORDER.filter((t) => {
      const cols = [...(PK_PARTS[t] ?? []), 'extra']
      return !buildMergeUpsertSql(t, cols)?.includes('ON CONFLICT')
    })
    expect(ohneUpsert).toEqual([])
  })

  it('importiert Medium-Zuordnungen und führt sie beim zweiten Import zusammen', async () => {
    const ziel = schemaDb()
    // Nur die Verknüpfungstabelle im Blick – Medien/Ausrüstung selbst sind hier nicht Gegenstand
    ziel.exec('PRAGMA foreign_keys = OFF')
    const bundle = (createdAt: string): BackupBundle => ({
      meta: { formatVersion: BACKUP_FORMAT_VERSION, exportedAt: createdAt, domains: ['wartung'] },
      data: {
        verbrauch_medien_ausruestung: [
          { medium_id: 'm1', equipment_id: 'e1', created_at: createdAt, mandant_id: 'mandant_bestand' },
          { medium_id: 'm1', equipment_id: 'e2', created_at: createdAt, mandant_id: 'mandant_bestand' },
        ],
      },
    })

    const erst = await importBackupBundle(asD1(ziel), 'plattform', bundle('2026-01-01 00:00:00'), { dryRun: false, mode: 'mergeById' })
    expect(erst.errors).toEqual([])
    expect(erst.tablesWritten.verbrauch_medien_ausruestung).toBe(2)

    const zweit = await importBackupBundle(asD1(ziel), 'plattform', bundle('2026-02-01 00:00:00'), { dryRun: false, mode: 'mergeById' })
    expect(zweit.errors).toEqual([])
    expect(
      ziel.prepare('SELECT medium_id, equipment_id, created_at FROM verbrauch_medien_ausruestung ORDER BY equipment_id').all()
    ).toEqual([
      { medium_id: 'm1', equipment_id: 'e1', created_at: '2026-02-01 00:00:00' },
      { medium_id: 'm1', equipment_id: 'e2', created_at: '2026-02-01 00:00:00' },
    ])
  })
})

describe('Daten-Backup: 1.x-Sicherung ohne Team (#403)', () => {
  it('legt Zeilen ohne mandant_id im Bestands-Team an, auch wo das Team Teil des Schlüssels ist', async () => {
    const ziel = schemaDb()
    const bundle = (bis: string): BackupBundle => ({
      meta: { formatVersion: 1, exportedAt: '2026-01-01 00:00:00', domains: ['tools'] },
      data: { attention_snooze: [{ item_key: 'wartung:f1', snoozed_until: bis, created_at: '2026-01-01 00:00:00' }] },
    })

    const erst = await importBackupBundle(asD1(ziel), 'plattform', bundle('2027-01-10'), { dryRun: false, mode: 'mergeById' })
    expect(erst.errors).toEqual([])
    const zweit = await importBackupBundle(asD1(ziel), 'plattform', bundle('2027-02-01'), { dryRun: false, mode: 'mergeById' })
    expect(zweit.errors).toEqual([])
    expect(ziel.prepare('SELECT mandant_id, item_key, snoozed_until FROM attention_snooze').all()).toEqual([
      { mandant_id: 'mandant_bestand', item_key: 'wartung:f1', snoozed_until: '2027-02-01' },
    ])
  })
})

describe('Daten-Backup: Mitgliedschaften und Altspalten (#403)', () => {
  const konto = (id: string, role: string) => ({
    id,
    email: `${id}@example.test`,
    password_hash: 'x',
    role,
    created_at: '2026-01-01 00:00:00',
    updated_at: '2026-01-01 00:00:00',
  })

  it('1.x-Backup ohne Mitgliedschaften: Konten kommen mit der Altrolle ins Bestands-Team', async () => {
    const ziel = schemaDb()
    const res = await importBackupBundle(
      asD1(ziel),
      'plattform',
      { meta: { formatVersion: 1, exportedAt: '2026-01-01 00:00:00', domains: ['auth'] }, data: { users: [konto('u-alt', 'admin')] } },
      { dryRun: false, mode: 'mergeById' }
    )
    expect(res.errors).toEqual([])
    expect(ziel.prepare("SELECT mandant_id, rolle FROM mandant_mitglieder WHERE user_id = 'u-alt'").all()).toEqual([
      { mandant_id: 'mandant_bestand', rolle: 'admin' },
    ])
  })

  it('2.0-Backup mit Mitgliedschaften: Altspalte users.role zählt nicht, Konto ohne Team bleibt ohne Team', async () => {
    const ziel = schemaDb()
    ziel.exec("INSERT INTO mandanten (id, name) VALUES ('team-b', 'B')")
    const res = await importBackupBundle(
      asD1(ziel),
      'plattform',
      {
        meta: { formatVersion: BACKUP_FORMAT_VERSION, exportedAt: '2027-01-01 00:00:00', domains: ['auth'] },
        data: {
          users: [konto('u-b', 'system_admin'), konto('u-ohne', 'system_admin')],
          mandant_mitglieder: [{ user_id: 'u-b', mandant_id: 'team-b', rolle: 'member', mitreisender_id: null }],
        },
      },
      { dryRun: false, mode: 'mergeById' }
    )
    expect(res.errors).toEqual([])
    expect(ziel.prepare("SELECT user_id, mandant_id, rolle FROM mandant_mitglieder WHERE user_id IN ('u-b', 'u-ohne')").all()).toEqual([
      { user_id: 'u-b', mandant_id: 'team-b', rolle: 'member' },
    ])
  })

  it('2.0-Backup: gleiche E-Mail → Mitgliedschaft landet beim bestehenden Konto; Altspalten werden nicht übernommen', async () => {
    const ziel = schemaDb()
    ziel.exec(`
      INSERT INTO mandanten (id, name) VALUES ('team-b', 'B');
      INSERT INTO users (id, email, password_hash, role) VALUES ('u-da', 'u-backup@example.test', 'y', 'standard');
      INSERT INTO mitreisende (id, name) VALUES ('m1', 'Anna');
    `)
    const res = await importBackupBundle(
      asD1(ziel),
      'plattform',
      {
        meta: { formatVersion: BACKUP_FORMAT_VERSION, exportedAt: '2027-01-01 00:00:00', domains: ['auth'] },
        data: {
          users: [{ ...konto('u-backup', 'admin'), mitreisender_id: 'm1' }],
          mandant_mitglieder: [{ user_id: 'u-backup', mandant_id: 'team-b', rolle: 'admin', mitreisender_id: null }],
        },
      },
      { dryRun: false, mode: 'mergeById' }
    )
    expect(res.errors).toEqual([])
    expect(ziel.prepare("SELECT user_id, mandant_id FROM mandant_mitglieder WHERE mandant_id = 'team-b'").all()).toEqual([
      { user_id: 'u-da', mandant_id: 'team-b' },
    ])
    expect(ziel.prepare("SELECT mitreisender_id FROM users WHERE id = 'u-da'").get()).toEqual({ mitreisender_id: null })
  })
})
