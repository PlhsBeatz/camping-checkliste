/**
 * Backup-Bundle in D1 importieren (mergeById = UPSERT: ON CONFLICT … DO UPDATE, kein INSERT OR REPLACE bei RESTRICT-Ketten).
 * Für ein Team (#407): nur dessen Tabellen, jede Zeile bekommt das Team, bestehende Zeilen anderer
 * Teams werden nie überschrieben, Verweise und R2-Dateien nur innerhalb des Teams (`team-import.ts`).
 */
import type { D1Database, D1PreparedStatement, R2Bucket } from '@cloudflare/workers-types'

import type { BackupBundle, ImportResult, ImportMode } from './types'
import { BACKUP_FORMAT_VERSION } from './types'
import { BACKUP_TABLE_ORDER, NICHT_IN_TEAM_SICHERUNG, PK_PARTS, type Sicherungsbereich } from './tables'
import {
  fremdeR2Schluessel,
  r2SchluesselDesTeams,
  stelleAltschluesselUm,
  teamDarfSchluesselHalten,
  zeilenMitFremdenVerweisen,
} from './team-import'
import { grundrissSchluesselZulaessig, schluesselImTeam } from '@/lib/r2-team'
import { collectR2KeysFromBackupData } from './r2-keys'
import { AUSRUESTUNG_LIFECYCLE_COLUMNS } from '@/lib/equipment-lifecycle'
import { putR2CampingPhotosFromBackup, parseR2CampingPhotosFromRaw, putBinaryR2ObjectsToBucket, contentTypeFromKey, type R2BinaryFile } from './r2-camping-photos'
import { ergaenzeFehlendeMitgliedschaften } from '@/lib/db/mitgliedschaften'
import { transportZeileFuerImport } from '@/lib/db/transport-name'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'

function asRecord(v: unknown): Record<string, unknown> | null {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>
  return null
}

export function normalizeImportBundle(raw: unknown): { bundle: BackupBundle; warnings: string[] } {
  const warnings: string[] = []
  if (!raw || typeof raw !== 'object') {
    throw new Error('Ungültiges Backup: kein Objekt')
  }
  const obj = raw as Record<string, unknown>
  const metaRaw = asRecord(obj.meta)
  const dataRaw = asRecord(obj.data)
  if (!dataRaw) throw new Error('Ungültiges Backup: data fehlt oder ist kein Objekt')

  let formatVersion: number = BACKUP_FORMAT_VERSION
  if (metaRaw?.formatVersion !== undefined && metaRaw.formatVersion !== null) {
    const v = Number(metaRaw.formatVersion)
    if (!Number.isFinite(v)) warnings.push('formatVersion unklar — es wird fortgesetzt.')
    else formatVersion = v
  } else warnings.push(`meta.formatVersion fehlt — angenommen: ${BACKUP_FORMAT_VERSION}`)

  const exportedAt =
    typeof metaRaw?.exportedAt === 'string' ? metaRaw.exportedAt : new Date().toISOString()
  const domains = Array.isArray(metaRaw?.domains)
    ? (metaRaw!.domains as unknown[]).filter((d): d is string => typeof d === 'string')
    : ([] as string[])
  const options = asRecord(metaRaw?.options) ?? undefined

  const data: Record<string, Record<string, unknown>[]> = {}
  for (const [k, v] of Object.entries(dataRaw)) {
    if (!Array.isArray(v)) {
      warnings.push(`Tabelle ${k}: Wert ist kein Array — übersprungen.`)
      continue
    }
    data[k] = v.map((row) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return {}
      return { ...(row as Record<string, unknown>) }
    })
  }

  const r2Parsed = parseR2CampingPhotosFromRaw(obj.r2CampingPhotos)
  warnings.push(...r2Parsed.warnings)

  const bundle: BackupBundle = {
    meta: {
      formatVersion,
      exportedAt,
      domains,
      options: options as BackupBundle['meta']['options'],
    },
    data,
    r2CampingPhotos: r2Parsed.entries.length > 0 ? r2Parsed.entries : undefined,
  }
  return { bundle, warnings }
}

/**
 * Worker-Limit: Pro Request sind nur ~1.000 Aufrufe an Cloudflare-Dienste (D1, R2, …) erlaubt
 * (Free-Tier). Ein `db.batch()` zählt als ein Aufruf. Darüber schlägt jede weitere Abfrage fehl –
 * früher wurde jede Zeile einzeln geschrieben, sodass große Sicherungen nach ~1.000 Zeilen
 * abbrachen (inkl. irreführender „PRAGMA fehlgeschlagen“-Warnungen).
 */
const MAX_D1_AUFRUFE = 900
/** Puffer für Nacharbeiten (Mitgliedschaften aus 1.x) nach dem Schreiben */
const D1_AUFRUFE_RESERVE = 10
/** Zeilen pro `db.batch()`; ein Batch ist atomar (Fehler → kompletter Block zurückgerollt). */
const SCHREIB_BATCH_GROESSE = 50

class D1Budget {
  used = 0
  constructor(private readonly max: number) {}
  /** true, wenn noch `n` Aufrufe frei sind (und verbucht sie) */
  take(n = 1): boolean {
    if (this.used + n > this.max) return false
    this.used += n
    return true
  }
}

function isSubrequestLimitError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e)
  return /too many (api requests|subrequests)/i.test(msg)
}

interface TableSchema {
  columns: Set<string>
  /** Spalte → referenzierte Tabelle und Spalte (`to` leer = Primärschlüssel `id`) */
  foreignKeys: { from: string; table: string; to: string }[]
}

/**
 * Spalten und Fremdschlüssel aller betroffenen Tabellen – möglichst in einem einzigen Batch.
 * Tabellennamen stammen ausschließlich aus BACKUP_TABLE_ORDER (Whitelist), daher Interpolation ok.
 * Fehlende Tabellen liefern bei PRAGMA eine leere Ergebnisliste.
 */
async function loadTableSchemas(
  db: D1Database,
  tables: string[],
  budget: D1Budget
): Promise<Map<string, TableSchema>> {
  const out = new Map<string, TableSchema>()
  if (tables.length === 0) return out

  const toSchema = (
    cols: { name?: string }[],
    fks: { from?: string; table?: string; to?: string | null }[]
  ): TableSchema => ({
    columns: new Set(cols.map((c) => c.name).filter((n): n is string => Boolean(n))),
    foreignKeys: fks
      .filter((f) => typeof f.from === 'string' && typeof f.table === 'string')
      .map((f) => ({ from: f.from as string, table: f.table as string, to: f.to || 'id' })),
  })

  if (budget.take()) {
    try {
      const stmts = tables.flatMap((t) => [
        db.prepare(`PRAGMA table_info(${t})`),
        db.prepare(`PRAGMA foreign_key_list(${t})`),
      ])
      const res = await db.batch<Record<string, unknown>>(stmts)
      tables.forEach((t, i) => {
        out.set(
          t,
          toSchema(
            (res[i * 2]?.results ?? []) as { name?: string }[],
            (res[i * 2 + 1]?.results ?? []) as { from?: string; table?: string; to?: string | null }[]
          )
        )
      })
      return out
    } catch {
      /* Rückfall: einzeln abfragen */
    }
  }

  for (const t of tables) {
    if (!budget.take(2)) break
    try {
      const cols = await db.prepare(`PRAGMA table_info(${t})`).all<{ name?: string }>()
      let fks: { from?: string; table?: string; to?: string | null }[] = []
      try {
        fks = (await db.prepare(`PRAGMA foreign_key_list(${t})`).all<{ from?: string; table?: string; to?: string | null }>())
          .results ?? []
      } catch {
        /* ohne FK-Info → statische Reihenfolge */
      }
      out.set(t, toSchema(cols.results ?? [], fks))
    } catch {
      /* Tabelle bleibt unbekannt → wird übersprungen */
    }
  }
  return out
}

/**
 * Topologische Sortierung nach Fremdschlüsseln (Eltern vor Kindern).
 * Tiebreak und Rückfall bei Zyklen: Reihenfolge in BACKUP_TABLE_ORDER.
 */
export function orderTablesForImport(
  tables: string[],
  dependsOn: (table: string) => string[]
): { order: string[]; cycle: string[] } {
  const set = new Set(tables)
  const staticIndex = (t: string) => {
    const i = BACKUP_TABLE_ORDER.indexOf(t)
    return i === -1 ? Number.MAX_SAFE_INTEGER : i
  }
  const remaining = [...tables].sort((x, y) => staticIndex(x) - staticIndex(y))
  const placed = new Set<string>()
  const order: string[] = []
  const cycle: string[] = []
  while (remaining.length > 0) {
    const idx = remaining.findIndex((t) =>
      dependsOn(t).every((dep) => dep === t || !set.has(dep) || placed.has(dep))
    )
    const pick = idx === -1 ? 0 : idx
    if (idx === -1) cycle.push(remaining[0]!)
    const [t] = remaining.splice(pick, 1)
    placed.add(t!)
    order.push(t!)
  }
  return { order, cycle }
}

/**
 * Zeilen mit Selbstbezug (z. B. transportmittel.traeger_transport_id) so sortieren,
 * dass referenzierte Zeilen zuerst geschrieben werden.
 */
export function sortSelfReferencingRows(
  rows: Record<string, unknown>[],
  selfRefColumns: string[]
): Record<string, unknown>[] {
  if (selfRefColumns.length === 0 || rows.length < 2) return rows
  const ids = new Set(rows.map((r) => r.id).filter((v): v is string => typeof v === 'string'))
  const placed = new Set<string>()
  const remaining = [...rows]
  const out: Record<string, unknown>[] = []
  while (remaining.length > 0) {
    const idx = remaining.findIndex((r) =>
      selfRefColumns.every((c) => {
        const v = r[c]
        return typeof v !== 'string' || v === r.id || !ids.has(v) || placed.has(v)
      })
    )
    const [r] = remaining.splice(idx === -1 ? 0 : idx, 1)
    if (typeof r!.id === 'string') placed.add(r!.id)
    out.push(r!)
  }
  return out
}

/**
 * Primärschlüssel, die nicht `id` heißen (meist zusammengesetzt), als Konfliktziel für ON CONFLICT(…).
 * Abgeleitet aus PK_PARTS, damit neue Verknüpfungstabellen nicht auf INSERT OR REPLACE zurückfallen.
 * Wichtig: Kein INSERT OR REPLACE auf Eltern-Zeilen — SQLite würde zuerst DELETE ausführen;
 * Kinder mit ON DELETE RESTRICT blockieren dann (wie bei hauptkategorien → kategorien).
 */
export const COMPOSITE_PRIMARY_KEY: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(PK_PARTS).filter(([, parts]) => !(parts.length === 1 && parts[0] === 'id'))
)

/** Spalten, die users.id aus dem Backup tragen und bei E-Mail-Merge umgebogen werden müssen */
const USER_ID_REF_COLUMNS: Record<string, readonly string[]> = {
  // Altspalte aus 1.x (#403) – nur noch der Vollständigkeit halber umgebogen
  mitreisende: ['user_id'],
  // Mitgliedschaften sind ab 2.0 die einzige Verknüpfung Konto ↔ Team (#403)
  mandant_mitglieder: ['user_id'],
  einladungen: ['erstellt_von'],
  campingplatz_routen_cache: ['user_id'],
}

/**
 * Wenn in der DB bereits ein Konto mit gleicher E-Mail existiert (andere id als im Backup),
 * darf kein INSERT mit der Backup-id erfolgen — UNIQUE auf users.email würde scheitern.
 * Map: Backup-user-id → bestehende users.id in der Ziel-DB.
 */
async function buildUserIdRemapForEmailCollisions(
  db: D1Database,
  userRows: Record<string, unknown>[],
  budget: D1Budget
): Promise<Map<string, string>> {
  const remap = new Map<string, string>()
  if (!budget.take()) return remap
  /** Eine Abfrage statt einer pro Benutzer (Worker-Limit); Benutzerzahl ist klein. */
  const existingRows =
    (await db.prepare('SELECT id, email FROM users').all<{ id: string; email: string | null }>()).results ?? []
  const idByEmail = new Map<string, string>()
  for (const r of existingRows) {
    if (typeof r.email === 'string' && r.email.trim()) idByEmail.set(r.email.trim().toLowerCase(), r.id)
  }
  for (const raw of userRows) {
    const bid = raw.id
    const email = raw.email
    if (typeof bid !== 'string' || typeof email !== 'string' || !email.trim()) continue

    const existingId = idByEmail.get(email.trim().toLowerCase())
    if (existingId && existingId !== bid) {
      remap.set(bid, existingId)
    }
  }
  return remap
}

/**
 * Altspalten `users.mitreisender_id` und `mitreisende.user_id` (UNIQUE, #403): Ab 2.0 bedeutungslos –
 * aus einem 2.0-Backup nicht übernehmen, sonst drohen UNIQUE-/FK-Konflikte beim Zusammenführen.
 * Backups aus 1.x behalten sie für `ergaenzeFehlendeMitgliedschaften`.
 */
function ohneAltspalten(table: string, row: Record<string, unknown>, backupAus1x: boolean): Record<string, unknown> {
  if (backupAus1x) return row
  if (table === 'users' && (row.mitreisender_id != null || row.letzter_mandant_id != null)) {
    // letzter_mandant_id: Team-Auswahl des Geräts/Kontos, nach einem Restore ohne Bedeutung (#405)
    return { ...row, mitreisender_id: null, letzter_mandant_id: null }
  }
  if (table === 'mitreisende' && row.user_id != null) return { ...row, user_id: null }
  return row
}

function applyUserIdRemapToRow(
  table: string,
  row: Record<string, unknown>,
  remap: Map<string, string>
): Record<string, unknown> {
  const cols = USER_ID_REF_COLUMNS[table]
  if (!cols || remap.size === 0) return row
  let changed = false
  const out: Record<string, unknown> = { ...row }
  for (const c of cols) {
    if (!(c in out)) continue
    const v = out[c]
    if (typeof v === 'string' && remap.has(v)) {
      out[c] = remap.get(v)
      changed = true
    }
  }
  return changed ? out : row
}

function buildUserUpsertStatement(
  db: D1Database,
  rawRow: Record<string, unknown>,
  allowed: Set<string>,
  userIdRemap: Map<string, string>
): D1PreparedStatement | null {
  const backupId = String(rawRow.id ?? '')
  if (!backupId) throw new Error('users-Zeile ohne id')

  const data = filterRowForTable('users', rawRow, allowed)
  const targetId = userIdRemap.get(backupId) ?? backupId

  if (userIdRemap.has(backupId)) {
    const rest = { ...data }
    delete rest.id
    const setCols = Object.keys(rest)
    if (setCols.length === 0) return null
    const sql = `UPDATE users SET ${setCols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`
    return db.prepare(sql).bind(...setCols.map((c) => rest[c]), targetId)
  }

  const cols = Object.keys(data)
  const sql = buildMergeUpsertSql('users', cols)
  if (sql === null) {
    throw new Error('users: UPSERT nicht erzeugbar')
  }
  return db.prepare(sql).bind(...cols.map((c) => data[c]))
}

/**
 * Merge ohne impliziten DELETE: INSERT … ON CONFLICT DO UPDATE (= UPSERT).
 * INSERT OR REPLACE würde bei bestehendem PK löschen → RESTRICT-Kinder verweigern FK.
 */
export function buildMergeUpsertSql(table: string, cols: string[], nurEigenesTeam = false): string | null {
  // Team-Import: eine bestehende Zeile eines anderen Teams bleibt unverändert (#407)
  const guard = nurEigenesTeam && cols.includes('mandant_id') ? ` WHERE ${table}.mandant_id = excluded.mandant_id` : ''
  const pkParts = COMPOSITE_PRIMARY_KEY[table]
  if (pkParts) {
    const missing = pkParts.filter((c) => !cols.includes(c))
    if (missing.length > 0) return null
    const conflict = pkParts.join(', ')
    const updates = cols.filter((c) => !pkParts.includes(c))
    const qm = cols.map(() => '?').join(', ')
    const insertPart = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${qm})`
    if (updates.length === 0) {
      return `${insertPart} ON CONFLICT(${conflict}) DO NOTHING`
    }
    const setClause = updates.map((c) => `${c} = excluded.${c}`).join(', ')
    return `${insertPart} ON CONFLICT(${conflict}) DO UPDATE SET ${setClause}${guard}`
  }

  if (cols.includes('id')) {
    const updates = cols.filter((c) => c !== 'id')
    const qm = cols.map(() => '?').join(', ')
    const insertPart = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${qm})`
    if (updates.length === 0) {
      return `${insertPart} ON CONFLICT(id) DO NOTHING`
    }
    const setClause = updates.map((c) => `${c} = excluded.${c}`).join(', ')
    return `${insertPart} ON CONFLICT(id) DO UPDATE SET ${setClause}${guard}`
  }

  /** Extrem selten für unsere Stammdaten-Tabellen; REPLACE riskiert weiter FK-Probleme. */
  if (nurEigenesTeam) return null
  const qm = cols.map(() => '?').join(', ')
  return `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${qm})`
}

function filterRowForTable(
  table: string,
  row: Record<string, unknown>,
  allowed: Set<string>
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(row)) {
    if (!allowed.has(k)) continue
    if (val === undefined) continue
    out[k] = val
  }
  return out
}

export async function importBackupBundle(
  db: D1Database,
  bereich: Sicherungsbereich,
  bundle: BackupBundle,
  opts: { dryRun: boolean; mode: ImportMode; r2Bucket?: R2Bucket | null; r2FilesFromZip?: Map<string, Uint8Array> | null }
): Promise<ImportResult> {
  const warnings: string[] = []
  const errors: string[] = []
  const tablesWritten: Record<string, number> = {}
  const sourceFormatVersion = Number(bundle.meta.formatVersion) || 1

  if (opts.mode !== 'mergeById') {
    errors.push(`Import-Modus "${opts.mode}" wird nicht unterstützt.`)
    return {
      dryRun: opts.dryRun,
      mode: opts.mode,
      sourceFormatVersion,
      tablesWritten: {},
      warnings,
      errors,
    }
  }

  const budget = new D1Budget(MAX_D1_AUFRUFE - D1_AUFRUFE_RESERVE)
  const team = bereich === 'plattform' ? null : bereich.mandantId
  if (team) {
    const ausgelassen = Object.keys(bundle.data).filter((t) => NICHT_IN_TEAM_SICHERUNG.has(t) && bundle.data[t]?.length)
    if (ausgelassen.length > 0) {
      warnings.push(`Nicht Teil der Team-Sicherung, übersprungen: ${ausgelassen.join(', ')}`)
    }
    const data = Object.fromEntries(Object.entries(bundle.data).filter(([t]) => !NICHT_IN_TEAM_SICHERUNG.has(t)))
    bundle = stelleAltschluesselUm({ ...bundle, data }, team)
  }
  const tablesInBundle = BACKUP_TABLE_ORDER.filter((t) => bundle.data[t]?.length)
  /** mitreisende/users immer mitladen – für E-Mail-Abgleich und Nacharbeit nach dem Import */
  const schemaTables = [...new Set([...tablesInBundle, 'users', 'mitreisende'])]
  const schemas = await loadTableSchemas(db, schemaTables, budget)
  if (team) {
    // Referenzierte Tabellen außerhalb der Datei: Team-Spalte für die Verweisprüfung kennen
    const eltern = [...new Set([...schemas.values()].flatMap((sc) => sc.foreignKeys.map((f) => f.table)))].filter(
      (t) => !schemas.has(t)
    )
    for (const [t, sc] of await loadTableSchemas(db, eltern, budget)) schemas.set(t, sc)
  }
  const schemaOf = (t: string): TableSchema | undefined => {
    const sc = schemas.get(t)
    return sc && sc.columns.size > 0 ? sc : undefined
  }

  const userBundleRows = bundle.data['users'] ?? []
  // Backup aus 1.x: ohne Mitgliedschaften (beide Tabellen liegen in AUTH_TABLES, kommen also gemeinsam)
  const backupOhneMitgliedschaften = (bundle.data['mandant_mitglieder'] ?? []).length === 0

  let userIdRemap = new Map<string, string>()
  if (userBundleRows.length > 0 && schemaOf('users')) {
    userIdRemap = await buildUserIdRemapForEmailCollisions(db, userBundleRows, budget)
    if (userIdRemap.size > 0) {
      warnings.push(
        `${userIdRemap.size} Benutzerkonto(n) aus dem Backup haben dieselbe E-Mail wie bereits in der Datenbank — die bestehende Zeile wird mit den Backup-Daten aktualisiert; Verweise im Backup werden auf deren \`id\` umgebogen (verhindert SQLITE_CONSTRAINT UNIQUE auf users.email).`
      )
    }
    const seenEmail = new Map<string, string>()
    const duplicateEmails: string[] = []
    for (const r of userBundleRows) {
      if (typeof r.email !== 'string' || typeof r.id !== 'string' || !r.email.trim()) continue
      const k = r.email.trim().toLowerCase()
      if (seenEmail.has(k) && seenEmail.get(k) !== r.id) duplicateEmails.push(r.email.trim())
      else seenEmail.set(k, r.id)
    }
    if (duplicateEmails.length > 0) {
      warnings.push(`users: dieselbe E-Mail mehrfach im Backup: ${[...new Set(duplicateEmails)].join(', ')}`)
    }
  }

  const { order, cycle } = orderTablesForImport(tablesInBundle, (t) =>
    (schemaOf(t)?.foreignKeys ?? []).map((f) => f.table)
  )
  if (cycle.length > 0) {
    warnings.push(
      `Zyklische Fremdschlüssel zwischen Tabellen (${cycle.join(', ')}) — Reihenfolge laut Standardliste.`
    )
  }

  /** Team-Import: R2-Schlüssel anderer Teams (werden an den Zeilen geleert) */
  let fremdeKeys = new Set<string>()
  if (team) {
    const keys = collectR2KeysFromBackupData(bundle.data)
    if (keys.length > 0 && budget.take()) fremdeKeys = await fremdeR2Schluessel(db, team, keys)
  }
  let geleerteKeys = 0
  let fremdeVerweise = 0
  let nichtUebernommen = 0

  /** Gesetzt, sobald das Aufruf-Budget erschöpft ist – danach wird nichts mehr geschrieben. */
  let abgebrochen = false
  const nichtImportiert: string[] = []

  for (const table of order) {
    if (abgebrochen) {
      nichtImportiert.push(table)
      continue
    }
    const schema = schemaOf(table)
    if (!schema) {
      warnings.push(`Tabelle ${table}: existiert nicht in der Zieldatenbank — übersprungen.`)
      continue
    }
    const allowed = schema.columns
    const selfRefCols = schema.foreignKeys.filter((f) => f.table === table).map((f) => f.from)
    const rows = sortSelfReferencingRows(bundle.data[table] ?? [], selfRefCols)
    if (rows.length === 0) continue

    if (table === 'ausruestungsgegenstaende') {
      const missingLifecycle = AUSRUESTUNG_LIFECYCLE_COLUMNS.filter((col) => {
        if (allowed.has(col)) return false
        return rows.some((row) => row[col] != null && row[col] !== '')
      })
      if (missingLifecycle.length > 0) {
        warnings.push(
          `ausruestungsgegenstaende: Backup enthält ${missingLifecycle.join(', ')}, die Zieldatenbank hat diese Spalten nicht — Werte werden übersprungen. Migration 0058 anwenden.`
        )
      }
    }

    /** Vorbereitete Schreibvorgänge dieser Tabelle (Label für Fehlermeldungen) */
    const pending: { label: string; stmt: D1PreparedStatement }[] = []

    // Team-Import: Verweise nur auf Datensätze des eigenen Teams (sonst z. B. Kategorien unter
    // einer Hauptkategorie eines anderen Teams)
    let schlecht = new Set<number>()
    if (team) {
      const verweise = schema.foreignKeys.filter((fk) => schemaOf(fk.table)?.columns.has('mandant_id'))
      if (verweise.length > 0 && budget.take()) {
        schlecht = await zeilenMitFremdenVerweisen(db, team, rows, verweise, (parent, to) =>
          // Selbstverweise und Probelauf: Zeilen derselben Datei gelten als vorhanden
          parent === table || opts.dryRun
            ? new Set((bundle.data[parent] ?? []).map((r) => r[to]).filter((w) => w != null).map(String))
            : new Set()
        )
        fremdeVerweise += schlecht.size
      }
    }

    for (const [rowIndex, rawRow] of rows.entries()) {
      if (schlecht.has(rowIndex)) continue
      if (table === 'users') {
        const ph = rawRow.password_hash
        if (ph === undefined || ph === null || ph === '') {
          warnings.push(
            `users: Zeile ${String(rawRow.id ?? '?')} ohne password_hash — übersprungen (typisch bei Export ohne includeAuth).`
          )
          continue
        }
        try {
          const stmt = buildUserUpsertStatement(db, ohneAltspalten(table, rawRow, backupOhneMitgliedschaften), allowed, userIdRemap)
          if (stmt) pending.push({ label: String(rawRow.id ?? '?'), stmt })
        } catch (e) {
          errors.push(`${table} ${String(rawRow.id ?? '?')}: ${e instanceof Error ? e.message : String(e)}`)
        }
        continue
      }

      const rowSource = applyUserIdRemapToRow(table, ohneAltspalten(table, rawRow, backupOhneMitgliedschaften), userIdRemap)
      if (table === 'einladungen') {
        const tok = rowSource.token
        if (tok === undefined || tok === null || String(tok) === '') {
          warnings.push(`einladungen: Zeile ${String(rowSource.id ?? '?')} ohne token — übersprungen.`)
          continue
        }
      }

      const row = filterRowForTable(
        table,
        table === 'transportmittel' && allowed.has('anzeigename') ? transportZeileFuerImport(rowSource) : rowSource,
        allowed
      )
      if (team) {
        // Jede Zeile gehört dem importierenden Team – egal, was die Datei sagt
        row.mandant_id = team
        if (
          typeof row.r2_object_key === 'string' &&
          (fremdeKeys.has(row.r2_object_key) || !teamDarfSchluesselHalten(row.r2_object_key, team))
        ) {
          row.r2_object_key = null
          geleerteKeys++
        }
        // Grundriss-Bild: nur Katalog-Bilder oder Dateien des Teams (sonst liest die Grundriss-Route fremde Dateien)
        if (
          typeof row.grundriss_bild_r2_key === 'string' &&
          !grundrissSchluesselZulaessig(row.grundriss_bild_r2_key, team)
        ) {
          row.grundriss_bild_r2_key = null
          row.grundriss_bild_content_type = null
          geleerteKeys++
        }
      } else if (allowed.has('mandant_id') && (row.mandant_id === undefined || row.mandant_id === null)) {
        // 1.x-Backups kennen kein Team: ins Bestands-Team (wie der Spalten-Default). Nötig, wo
        // mandant_id Teil des Primärschlüssels ist (z. B. attention_snooze, #403)
        row.mandant_id = BESTAND_MANDANT_ID
      }
      const cols = Object.keys(row)
      if (cols.length === 0) continue

      const sql = buildMergeUpsertSql(table, cols, !!team)
      if (sql === null) {
        const need = COMPOSITE_PRIMARY_KEY[table]?.join(', ') ?? '?'
        errors.push(
          `${table}: Exportzeile ohne vollständigen Composite-Schlüssel (${need}); id=${String(rowSource.id ?? '–')}`
        )
        continue
      }
      pending.push({
        label: String(rowSource.id ?? rowSource.user_id ?? pending.length),
        stmt: db.prepare(sql).bind(...cols.map((c) => row[c])),
      })
    }

    let count = 0
    if (opts.dryRun) {
      count = pending.length
    } else {
      for (let i = 0; i < pending.length && !abgebrochen; i += SCHREIB_BATCH_GROESSE) {
        const chunk = pending.slice(i, i + SCHREIB_BATCH_GROESSE)
        if (!budget.take()) {
          abgebrochen = true
          break
        }
        try {
          const res = await db.batch(chunk.map((c) => c.stmt))
          // Team-Import: Zeilen eines anderen Teams mit derselben ID bleiben unverändert (0 Änderungen)
          count += team ? res.reduce((n, r) => n + (Number(r.meta?.changes) > 0 ? 1 : 0), 0) : chunk.length
          continue
        } catch (e) {
          if (isSubrequestLimitError(e)) {
            abgebrochen = true
            break
          }
          /* Batch ist atomar zurückgerollt → einzeln wiederholen, um fehlerhafte Zeilen zu benennen */
        }
        for (const c of chunk) {
          if (!budget.take()) {
            abgebrochen = true
            break
          }
          try {
            const r = await c.stmt.run()
            if (!team || Number(r.meta?.changes) > 0) count++
          } catch (e) {
            if (isSubrequestLimitError(e)) {
              abgebrochen = true
              break
            }
            errors.push(`${table} ${c.label}: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
      }
      if (abgebrochen) nichtImportiert.push(`${table} (teilweise: ${count}/${pending.length})`)
      else if (team) nichtUebernommen += pending.length - count
    }
    tablesWritten[table] = count
  }

  if (fremdeVerweise > 0) {
    warnings.push(`${fremdeVerweise} Zeile(n) übersprungen: Sie verweisen auf Daten, die es in diesem Team nicht gibt.`)
  }
  if (geleerteKeys > 0) {
    warnings.push(`${geleerteKeys} Datei-Verweis(e) entfernt: Die Datei gehört nicht zu diesem Team.`)
  }
  if (nichtUebernommen > 0) {
    warnings.push(`${nichtUebernommen} Zeile(n) nicht übernommen: Die ID ist bereits anderweitig vergeben.`)
  }

  if (abgebrochen) {
    errors.unshift(
      `Import angehalten: Limit von ca. ${MAX_D1_AUFRUFE} Datenbank-Aufrufen pro Anfrage erreicht. ` +
        'Bereits geschriebene Zeilen bleiben erhalten. Bitte den Import mit derselben Datei erneut starten – ' +
        `er führt Zeilen per ID zusammen und setzt fort. Nicht (vollständig) importiert: ${nichtImportiert.join(', ')}`
    )
  }

  // Backup aus 1.x enthält keine Mitgliedschaften – Konten sonst ohne Team ausgesperrt (#402).
  // Nur dann zählen die Altspalten users.role/users.mitreisender_id; ab 2.0 sind sie bedeutungslos (#403).
  if (!opts.dryRun && userBundleRows.length > 0 && backupOhneMitgliedschaften) {
    try {
      const backupUserIds = userBundleRows
        .map((r) => (typeof r.id === 'string' ? (userIdRemap.get(r.id) ?? r.id) : null))
        .filter((id): id is string => !!id)
      const ergaenzt = await ergaenzeFehlendeMitgliedschaften(db, backupUserIds)
      if (ergaenzt > 0) {
        warnings.push(`${ergaenzt} Benutzerkonto(n) ohne Team wurden dem Bestands-Team zugeordnet (Rolle aus dem Backup).`)
      }
    } catch (e) {
      warnings.push(`Mitgliedschaften konnten nicht ergänzt werden: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  let r2ObjectsWritten: number | undefined
  const zipFiles =
    team && opts.r2FilesFromZip
      ? new Map([...opts.r2FilesFromZip].map(([k, d]) => [schluesselImTeam(team, k), d] as const))
      : opts.r2FilesFromZip

  /** Team-Import: nur Dateien, die das Team nach dem Import verwendet – nie fremde überschreiben */
  const r2Erlaubt = async (keys: string[]): Promise<(k: string) => boolean> => {
    if (!team) return () => true
    if (opts.dryRun) {
      const inDatei = new Set(collectR2KeysFromBackupData(bundle.data))
      return (k) => inDatei.has(k) && !fremdeKeys.has(k) && teamDarfSchluesselHalten(k, team)
    }
    const erlaubt = await r2SchluesselDesTeams(db, team, keys)
    return (k) => erlaubt.has(k)
  }
  const meldeR2Uebersprungen = (n: number) => {
    if (n > 0) warnings.push(`${n} Datei(en) aus der Sicherung übersprungen: nicht von diesem Team verwendet.`)
  }

  if (zipFiles && zipFiles.size > 0) {
    const bucket = opts.r2Bucket
    if (!bucket) {
      warnings.push(
        `ZIP enthält ${zipFiles.size} R2-Datei(en), aber CAMPING_PHOTOS ist nicht gebunden — nur D1-Metadaten wurden importiert, keine Binärdaten.`
      )
    } else {
      const istErlaubt = await r2Erlaubt([...zipFiles.keys()])
      const files: R2BinaryFile[] = [...zipFiles.entries()]
        .filter(([key]) => istErlaubt(key))
        .map(([key, data]) => ({
          key,
          data,
          contentType: contentTypeFromKey(key),
        }))
      meldeR2Uebersprungen(zipFiles.size - files.length)
      const r2Result = await putBinaryR2ObjectsToBucket(bucket, files, opts.dryRun)
      warnings.push(...r2Result.warnings)
      errors.push(...r2Result.errors)
      r2ObjectsWritten = r2Result.written
    }
  } else {
    const r2Photos = bundle.r2CampingPhotos
    if (r2Photos && r2Photos.length > 0) {
      const bucket = opts.r2Bucket
      if (!bucket) {
        warnings.push(
          `Backup enthält ${r2Photos.length} R2-Bilddatei(en) (JSON-legacy), aber CAMPING_PHOTOS ist nicht gebunden — nur D1-Metadaten wurden importiert, keine Binärdaten.`
        )
      } else {
        const istErlaubt = await r2Erlaubt(r2Photos.map((p) => p.key))
        const erlaubtePhotos = r2Photos.filter((p) => istErlaubt(p.key))
        meldeR2Uebersprungen(r2Photos.length - erlaubtePhotos.length)
        const r2Result = await putR2CampingPhotosFromBackup(bucket, erlaubtePhotos, opts.dryRun)
        warnings.push(...r2Result.warnings)
        errors.push(...r2Result.errors)
        r2ObjectsWritten = r2Result.written
      }
    }
  }

  /** Tabellen im Bundle aber leer / nicht in order */
  for (const t of Object.keys(bundle.data)) {
    if (!BACKUP_TABLE_ORDER.includes(t)) {
      warnings.push(`Unbekannte Tabelle im Backup ignoriert: ${t}`)
    }
  }

  return {
    dryRun: opts.dryRun,
    mode: opts.mode,
    sourceFormatVersion,
    tablesWritten,
    warnings,
    errors,
    r2ObjectsWritten,
  }
}
