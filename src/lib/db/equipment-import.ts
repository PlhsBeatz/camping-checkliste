/**
 * Ausrüstungsimport (#324): Stammdaten + Gegenstände in **einem** D1-Batch anlegen bzw.
 * aktualisieren, Protokoll für „Rückgängig“.
 *
 * Free Tier: D1 erlaubt max. 100 Bind-Parameter pro Statement – alle Mengen laufen deshalb
 * als ein JSON-Parameter über `json_each`. So bleibt es bei wenigen Statements, egal wie
 * viele Zeilen importiert werden.
 */
import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { todayInAppTimezone } from '@/lib/app-timezone'
import type { ImportLogEntry, ImportResult, UndoResult } from '@/lib/equipment-import'

export type Ref = { id: string } | { ref: number }

export interface ImportItemInput {
  was: string
  kategorie: Ref
  transport?: Ref | null
  einzelgewicht?: number
  standard_anzahl?: number
  status?: string
  details?: string
  is_standard?: boolean
  erst_abreisetag_gepackt?: boolean
  mitreisenden_typ?: 'pauschal' | 'alle' | 'ausgewaehlte'
  standard_mitreisende?: string[]
  tags?: Ref[]
  links?: string[]
  anschaffungsdatum?: string | null
}

export interface ImportInput {
  quelle: string
  newHauptkategorien: { titel: string }[]
  newKategorien: { titel: string; hauptkategorie: Ref }[]
  newTransportmittel: { name: string; fahrzeugtyp: string }[]
  newTags: { titel: string }[]
  create: ImportItemInput[]
  update: (ImportItemInput & { id: string })[]
}

export class ImportValidationError extends Error {}

/** Spalten eines Gegenstands, die beim Rückgängigmachen wiederhergestellt werden. */
const SNAPSHOT_COLUMNS = [
  'was',
  'kategorie_id',
  'transport_id',
  'einzelgewicht',
  'standard_anzahl',
  'status',
  'details',
  'is_standard',
  'erst_abreisetag_gepackt',
  'mitreisenden_typ',
  'anschaffungsdatum',
  'ausgemustert_am',
] as const

interface ItemSnapshot {
  id: string
  row: Record<(typeof SNAPSHOT_COLUMNS)[number], unknown>
  tags: string[]
  links: string[]
  mitreisende: string[]
}

interface UndoData {
  items: string[]
  hauptkategorien: string[]
  kategorien: string[]
  transportmittel: string[]
  tags: string[]
  tagKategorie: string | null
  updated: ItemSnapshot[]
}

const IMPORT_TAG_KATEGORIE = 'Import'

/** Vorhandene IDs einer Tabelle – nur im Team (#403); fremde IDs gelten als unbekannt */
async function existingIds(
  db: D1Database,
  mandantId: string,
  table: string,
  ids: string[]
): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const res = await db
    .prepare(`SELECT id FROM ${table} WHERE mandant_id = ? AND id IN (SELECT value FROM json_each(?))`)
    .bind(mandantId, JSON.stringify([...new Set(ids)]))
    .all<{ id: string }>()
  return new Set((res.results ?? []).map((r) => r.id))
}

function refIds(refs: (Ref | null | undefined)[]): string[] {
  return refs.flatMap((r) => (r && 'id' in r ? [r.id] : []))
}

export async function importEquipment(
  db: D1Database,
  /** Aktives Team (#403): alle Verweise und neuen Zeilen gehören zu ihm */
  mandantId: string,
  input: ImportInput,
  userId: string | null
): Promise<ImportResult> {
  const items = [...input.create, ...input.update]

  // --- Referenzen prüfen (je Tabelle eine Abfrage) ---------------------------
  const [hkOk, katOk, trOk, tagOk, persOk, updOk] = await Promise.all([
    existingIds(db, mandantId, 'hauptkategorien', refIds(input.newKategorien.map((k) => k.hauptkategorie))),
    existingIds(db, mandantId, 'kategorien', refIds(items.map((i) => i.kategorie))),
    existingIds(db, mandantId, 'transportmittel', refIds(items.map((i) => i.transport))),
    existingIds(db, mandantId, 'tags', refIds(items.flatMap((i) => i.tags ?? []))),
    existingIds(db, mandantId, 'mitreisende', items.flatMap((i) => i.standard_mitreisende ?? [])),
    existingIds(db, mandantId, 'ausruestungsgegenstaende', input.update.map((u) => u.id)),
  ])
  const check = (ok: Set<string>, refs: (Ref | null | undefined)[], newCount: number, what: string) => {
    for (const r of refs) {
      if (!r) continue
      if ('id' in r && !ok.has(r.id)) throw new ImportValidationError(`${what} nicht gefunden`)
      if ('ref' in r && (r.ref < 0 || r.ref >= newCount)) throw new ImportValidationError(`${what}: ungültiger Verweis`)
    }
  }
  check(hkOk, input.newKategorien.map((k) => k.hauptkategorie), input.newHauptkategorien.length, 'Hauptkategorie')
  check(katOk, items.map((i) => i.kategorie), input.newKategorien.length, 'Kategorie')
  check(trOk, items.map((i) => i.transport), input.newTransportmittel.length, 'Transportmittel')
  check(tagOk, items.flatMap((i) => i.tags ?? []), input.newTags.length, 'Tag')
  for (const i of items) {
    for (const p of i.standard_mitreisende ?? []) {
      if (!persOk.has(p)) throw new ImportValidationError('Mitreisende/r nicht gefunden')
    }
  }
  for (const u of input.update) {
    if (!updOk.has(u.id)) throw new ImportValidationError('Zu aktualisierender Gegenstand nicht gefunden')
  }

  // Namensgleiche Stammdaten, die zwischenzeitlich angelegt wurden, wiederverwenden
  const hkIds = await resolveNamed(db, mandantId, 'hauptkategorien', 'titel', input.newHauptkategorien.map((h) => h.titel))
  const trIds = input.newTransportmittel.map(() => crypto.randomUUID())
  const tagIds = await resolveNamed(db, mandantId, 'tags', 'titel', input.newTags.map((t) => t.titel))

  const resolveHk = (r: Ref) => ('id' in r ? r.id : hkIds[r.ref]!.id)
  const katIds = input.newKategorien.map(() => crypto.randomUUID())
  // Kategorie-Titel sind je Hauptkategorie eindeutig → vorhandene übernehmen
  const katExisting = await db
    .prepare(
      `SELECT k.id, k.titel, k.hauptkategorie_id FROM kategorien k
       WHERE k.mandant_id = ? AND k.hauptkategorie_id IN (SELECT value FROM json_each(?))`
    )
    .bind(mandantId, JSON.stringify(input.newKategorien.map((k) => resolveHk(k.hauptkategorie))))
    .all<{ id: string; titel: string; hauptkategorie_id: string }>()
  const newKatRows: { id: string; titel: string; hauptkategorie_id: string }[] = []
  input.newKategorien.forEach((k, i) => {
    const hkId = resolveHk(k.hauptkategorie)
    const found = (katExisting.results ?? []).find(
      (e) => e.hauptkategorie_id === hkId && e.titel.trim().toLowerCase() === k.titel.trim().toLowerCase()
    )
    if (found) katIds[i] = found.id
    else newKatRows.push({ id: katIds[i]!, titel: k.titel.trim(), hauptkategorie_id: hkId })
  })

  const resolveKat = (r: Ref) => ('id' in r ? r.id : katIds[r.ref]!)
  const resolveTr = (r: Ref | null | undefined) => (r == null ? null : 'id' in r ? r.id : trIds[r.ref]!)
  const resolveTag = (r: Ref) => ('id' in r ? r.id : tagIds[r.ref]!.id)

  // Tag-Kategorie „Import“ für neue Tags (Tags brauchen eine Kategorie)
  let tagKategorieId: string | null = null
  let tagKategorieNew = false
  if (tagIds.some((t) => t.isNew)) {
    const tk = await db
      .prepare('SELECT id FROM tag_kategorien WHERE mandant_id = ? AND lower(titel) = lower(?) LIMIT 1')
      .bind(mandantId, IMPORT_TAG_KATEGORIE)
      .first<{ id: string }>()
    tagKategorieId = tk?.id ?? crypto.randomUUID()
    tagKategorieNew = !tk
  }

  // --- Schnappschüsse für Updates --------------------------------------------
  const updatedSnapshots = await snapshotItems(db, mandantId, input.update.map((u) => u.id))

  // --- Batch aufbauen ----------------------------------------------------------
  const today = todayInAppTimezone()
  const importId = crypto.randomUUID()
  const stmts: D1PreparedStatement[] = []
  const json = (v: unknown) => JSON.stringify(v)

  const newHks = hkIds.filter((h) => h.isNew)
  if (newHks.length > 0) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO hauptkategorien (id, titel, reihenfolge, mandant_id)
           SELECT json_extract(value, '$.id'), json_extract(value, '$.titel'),
                  (SELECT COALESCE(MAX(reihenfolge), 0) FROM hauptkategorien WHERE mandant_id = ?1) + key + 1, ?1
           FROM json_each(?2)`
        )
        .bind(mandantId, json(newHks.map((h) => ({ id: h.id, titel: h.titel }))))
    )
  }
  if (newKatRows.length > 0) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO kategorien (id, titel, hauptkategorie_id, reihenfolge, mandant_id)
           SELECT json_extract(value, '$.id'), json_extract(value, '$.titel'),
                  json_extract(value, '$.hk'),
                  (SELECT COALESCE(MAX(reihenfolge), 0) FROM kategorien WHERE mandant_id = ?1) + key + 1, ?1
           FROM json_each(?2)`
        )
        .bind(mandantId, json(newKatRows.map((k) => ({ id: k.id, titel: k.titel, hk: k.hauptkategorie_id }))))
    )
  }
  if (input.newTransportmittel.length > 0) {
    // Pflichtwerte als Platzhalter – Gewichte trägt man danach in den Stammdaten nach
    // `name` ist nur ein technischer Wert (ID), siehe transport-name.ts
    stmts.push(
      db
        .prepare(
          `INSERT INTO transportmittel (id, mandant_id, name, anzeigename, fahrzeugtyp, zul_gesamtgewicht, eigengewicht)
           SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.id'), json_extract(value, '$.name'),
                  json_extract(value, '$.typ'), 3500, 0
           FROM json_each(?)`
        )
        .bind(
          mandantId,
          json(input.newTransportmittel.map((t, i) => ({ id: trIds[i], name: t.name.trim(), typ: t.fahrzeugtyp })))
        )
    )
  }
  if (tagKategorieNew && tagKategorieId) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO tag_kategorien (id, titel, reihenfolge, mandant_id)
           VALUES (?1, ?2, (SELECT COALESCE(MAX(reihenfolge), 0) + 1 FROM tag_kategorien WHERE mandant_id = ?3), ?3)`
        )
        .bind(tagKategorieId, IMPORT_TAG_KATEGORIE, mandantId)
    )
  }
  const newTags = tagIds.filter((t) => t.isNew)
  if (newTags.length > 0) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO tags (id, titel, tag_kategorie_id, reihenfolge, mandant_id)
           SELECT json_extract(value, '$.id'), json_extract(value, '$.titel'), ?, key, ?
           FROM json_each(?)`
        )
        .bind(tagKategorieId, mandantId, json(newTags.map((t) => ({ id: t.id, titel: t.titel }))))
    )
  }

  // Neue Gegenstände
  const createRows = input.create.map((i) => {
    const status = i.status || 'Normal'
    return {
      id: crypto.randomUUID(),
      was: i.was.trim(),
      kategorie_id: resolveKat(i.kategorie),
      transport_id: resolveTr(i.transport),
      einzelgewicht: i.einzelgewicht ?? 0,
      standard_anzahl: i.standard_anzahl ?? 1,
      status,
      details: i.details ?? '',
      is_standard: i.is_standard ? 1 : 0,
      erst_abreisetag_gepackt: i.erst_abreisetag_gepackt ? 1 : 0,
      mitreisenden_typ: i.mitreisenden_typ ?? 'pauschal',
      anschaffungsdatum: i.anschaffungsdatum ?? null,
      ausgemustert_am: status === 'Ausgemustert' ? today : null,
    }
  })
  if (createRows.length > 0) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO ausruestungsgegenstaende
           (id, was, kategorie_id, transport_id, einzelgewicht, standard_anzahl, status, details,
            is_standard, erst_abreisetag_gepackt, mitreisenden_typ, anschaffungsdatum, ausgemustert_am, mandant_id)
           SELECT json_extract(value, '$.id'), json_extract(value, '$.was'),
                  json_extract(value, '$.kategorie_id'), json_extract(value, '$.transport_id'),
                  json_extract(value, '$.einzelgewicht'), json_extract(value, '$.standard_anzahl'),
                  json_extract(value, '$.status'), json_extract(value, '$.details'),
                  json_extract(value, '$.is_standard'), json_extract(value, '$.erst_abreisetag_gepackt'),
                  json_extract(value, '$.mitreisenden_typ'), json_extract(value, '$.anschaffungsdatum'),
                  json_extract(value, '$.ausgemustert_am'), ?
           FROM json_each(?)`
        )
        .bind(mandantId, json(createRows))
    )
  }

  // Aktualisierungen: nur Felder, die der Import liefert (has_* = 1)
  if (input.update.length > 0) {
    const upd = input.update.map((u) => ({
      id: u.id,
      was: u.was.trim(),
      kategorie_id: resolveKat(u.kategorie),
      has_transport: u.transport !== undefined ? 1 : 0,
      transport_id: resolveTr(u.transport),
      einzelgewicht: u.einzelgewicht ?? null,
      standard_anzahl: u.standard_anzahl ?? null,
      status: u.status ?? null,
      ausgemustert_am: u.status === 'Ausgemustert' ? today : null,
      has_details: u.details !== undefined ? 1 : 0,
      details: u.details ?? '',
      is_standard: u.is_standard === undefined ? null : u.is_standard ? 1 : 0,
      erst: u.erst_abreisetag_gepackt === undefined ? null : u.erst_abreisetag_gepackt ? 1 : 0,
      mitreisenden_typ: u.mitreisenden_typ ?? null,
      has_datum: u.anschaffungsdatum !== undefined ? 1 : 0,
      anschaffungsdatum: u.anschaffungsdatum ?? null,
    }))
    stmts.push(
      db
        .prepare(
          `UPDATE ausruestungsgegenstaende AS a SET
             was = j.was,
             kategorie_id = j.kategorie_id,
             transport_id = CASE WHEN j.has_transport = 1 THEN j.transport_id ELSE a.transport_id END,
             einzelgewicht = COALESCE(j.einzelgewicht, a.einzelgewicht),
             standard_anzahl = COALESCE(j.standard_anzahl, a.standard_anzahl),
             status = COALESCE(j.status, a.status),
             ausgemustert_am = CASE
               WHEN j.status IS NULL THEN a.ausgemustert_am
               WHEN j.status = 'Ausgemustert' THEN COALESCE(a.ausgemustert_am, j.ausgemustert_am)
               ELSE NULL END,
             details = CASE WHEN j.has_details = 1 THEN j.details ELSE a.details END,
             is_standard = COALESCE(j.is_standard, a.is_standard),
             erst_abreisetag_gepackt = COALESCE(j.erst, a.erst_abreisetag_gepackt),
             mitreisenden_typ = COALESCE(j.mitreisenden_typ, a.mitreisenden_typ),
             anschaffungsdatum = CASE WHEN j.has_datum = 1 THEN j.anschaffungsdatum ELSE a.anschaffungsdatum END,
             updated_at = datetime('now')
           FROM (
             SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.was') AS was,
                    json_extract(value, '$.kategorie_id') AS kategorie_id,
                    json_extract(value, '$.has_transport') AS has_transport,
                    json_extract(value, '$.transport_id') AS transport_id,
                    json_extract(value, '$.einzelgewicht') AS einzelgewicht,
                    json_extract(value, '$.standard_anzahl') AS standard_anzahl,
                    json_extract(value, '$.status') AS status,
                    json_extract(value, '$.ausgemustert_am') AS ausgemustert_am,
                    json_extract(value, '$.has_details') AS has_details,
                    json_extract(value, '$.details') AS details,
                    json_extract(value, '$.is_standard') AS is_standard,
                    json_extract(value, '$.erst') AS erst,
                    json_extract(value, '$.mitreisenden_typ') AS mitreisenden_typ,
                    json_extract(value, '$.has_datum') AS has_datum,
                    json_extract(value, '$.anschaffungsdatum') AS anschaffungsdatum
             FROM json_each(?)
           ) AS j
           WHERE a.id = j.id AND a.mandant_id = ?`
        )
        .bind(json(upd), mandantId)
    )
  }

  // Beziehungen: bei Updates nur ersetzen, wenn der Import sie liefert
  const relItems = [
    ...input.create.map((i, idx) => ({ id: createRows[idx]!.id, i, isUpdate: false })),
    ...input.update.map((u) => ({ id: u.id, i: u as ImportItemInput, isUpdate: true })),
  ]
  const relation = (
    table: string,
    col: string,
    pick: (i: ImportItemInput) => string[] | undefined,
    withId: boolean
  ) => {
    const replaced = relItems.filter((r) => r.isUpdate && pick(r.i) !== undefined).map((r) => r.id)
    if (replaced.length > 0) {
      stmts.push(
        db
          .prepare(`DELETE FROM ${table} WHERE mandant_id = ? AND gegenstand_id IN (SELECT value FROM json_each(?))`)
          .bind(mandantId, json(replaced))
      )
    }
    const pairs = relItems.flatMap((r) =>
      [...new Set(pick(r.i) ?? [])].map((v) => ({ id: crypto.randomUUID(), g: r.id, v }))
    )
    if (pairs.length === 0) return
    stmts.push(
      db
        .prepare(
          withId
            ? `INSERT INTO ${table} (id, gegenstand_id, ${col}, mandant_id)
               SELECT json_extract(value, '$.id'), json_extract(value, '$.g'), json_extract(value, '$.v'), ?
               FROM json_each(?)`
            : `INSERT OR IGNORE INTO ${table} (gegenstand_id, ${col}, mandant_id)
               SELECT json_extract(value, '$.g'), json_extract(value, '$.v'), ? FROM json_each(?)`
        )
        .bind(mandantId, json(pairs))
    )
  }
  relation('ausruestungsgegenstaende_tags', 'tag_id', (i) => i.tags?.map(resolveTag), false)
  relation('ausruestungsgegenstaende_links', 'url', (i) => i.links, true)
  relation(
    'ausruestungsgegenstaende_standard_mitreisende',
    'mitreisender_id',
    (i) => i.standard_mitreisende,
    false
  )

  const undo: UndoData = {
    items: createRows.map((r) => r.id),
    hauptkategorien: newHks.map((h) => h.id),
    kategorien: newKatRows.map((k) => k.id),
    transportmittel: trIds,
    tags: newTags.map((t) => t.id),
    tagKategorie: tagKategorieNew ? tagKategorieId : null,
    updated: updatedSnapshots,
  }
  stmts.push(
    db
      .prepare(
        `INSERT INTO ausruestung_importe (id, quelle, anzahl_neu, anzahl_aktualisiert, undo_json, created_by, mandant_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(importId, input.quelle.slice(0, 200), createRows.length, input.update.length, json(undo), userId, mandantId)
  )

  await db.batch(stmts)

  return {
    importId,
    created: createRows.length,
    updated: input.update.length,
    newHauptkategorien: newHks.length,
    newKategorien: newKatRows.length,
    newTransportmittel: trIds.length,
    newTags: newTags.length,
  }
}

/** Namen → vorhandene ID (ohne Groß/Klein) oder neue UUID. */
async function resolveNamed(
  db: D1Database,
  mandantId: string,
  table: 'hauptkategorien' | 'tags',
  col: 'titel',
  names: string[]
): Promise<{ id: string; titel: string; isNew: boolean }[]> {
  if (names.length === 0) return []
  const res = await db
    .prepare(
      `SELECT id, ${col} AS titel FROM ${table}
       WHERE mandant_id = ? AND lower(${col}) IN (SELECT lower(value) FROM json_each(?))`
    )
    .bind(mandantId, JSON.stringify(names.map((n) => n.trim())))
    .all<{ id: string; titel: string }>()
  const byName = new Map((res.results ?? []).map((r) => [r.titel.trim().toLowerCase(), r.id]))
  return names.map((n) => {
    const id = byName.get(n.trim().toLowerCase())
    return id ? { id, titel: n.trim(), isNew: false } : { id: crypto.randomUUID(), titel: n.trim(), isNew: true }
  })
}

async function snapshotItems(db: D1Database, mandantId: string, ids: string[]): Promise<ItemSnapshot[]> {
  if (ids.length === 0) return []
  const p = JSON.stringify(ids)
  const m = mandantId
  const [rows, tags, links, pers] = await db.batch([
    db
      .prepare(
        `SELECT id, ${SNAPSHOT_COLUMNS.join(', ')} FROM ausruestungsgegenstaende
         WHERE mandant_id = ? AND id IN (SELECT value FROM json_each(?))`
      )
      .bind(m, p),
    db
      .prepare(
        `SELECT gegenstand_id AS g, tag_id AS v FROM ausruestungsgegenstaende_tags
         WHERE mandant_id = ? AND gegenstand_id IN (SELECT value FROM json_each(?))`
      )
      .bind(m, p),
    db
      .prepare(
        `SELECT gegenstand_id AS g, url AS v FROM ausruestungsgegenstaende_links
         WHERE mandant_id = ? AND gegenstand_id IN (SELECT value FROM json_each(?))`
      )
      .bind(m, p),
    db
      .prepare(
        `SELECT gegenstand_id AS g, mitreisender_id AS v FROM ausruestungsgegenstaende_standard_mitreisende
         WHERE mandant_id = ? AND gegenstand_id IN (SELECT value FROM json_each(?))`
      )
      .bind(m, p),
  ])
  const group = (res: typeof tags) => {
    const m = new Map<string, string[]>()
    for (const r of (res!.results ?? []) as { g: string; v: string }[]) {
      m.set(r.g, [...(m.get(r.g) ?? []), r.v])
    }
    return m
  }
  const t = group(tags)
  const l = group(links)
  const pm = group(pers)
  return ((rows!.results ?? []) as Record<string, unknown>[]).map((r) => {
    const id = String(r.id)
    const row = Object.fromEntries(SNAPSHOT_COLUMNS.map((c) => [c, r[c] ?? null])) as ItemSnapshot['row']
    return { id, row, tags: t.get(id) ?? [], links: l.get(id) ?? [], mitreisende: pm.get(id) ?? [] }
  })
}

export async function listImports(db: D1Database, mandantId: string, limit = 10): Promise<ImportLogEntry[]> {
  const res = await db
    .prepare(
      `SELECT id, quelle, anzahl_neu, anzahl_aktualisiert, created_at, rueckgaengig_am
       FROM ausruestung_importe WHERE mandant_id = ? ORDER BY created_at DESC LIMIT ?`
    )
    .bind(mandantId, limit)
    .all<ImportLogEntry>()
  return res.results ?? []
}

/**
 * Import rückgängig machen: neue Gegenstände löschen (außer sie stehen schon auf einer
 * Packliste), aktualisierte auf den Schnappschuss zurücksetzen, neue Stammdaten löschen,
 * sofern nichts mehr darauf verweist. Ein Batch.
 */
export async function undoImport(
  db: D1Database,
  mandantId: string,
  importId: string
): Promise<UndoResult | null> {
  const log = await db
    .prepare('SELECT undo_json, rueckgaengig_am FROM ausruestung_importe WHERE id = ? AND mandant_id = ?')
    .bind(importId, mandantId)
    .first<{ undo_json: string; rueckgaengig_am: string | null }>()
  if (!log) return null
  if (log.rueckgaengig_am) throw new ImportValidationError('Import wurde bereits rückgängig gemacht')
  const undo = JSON.parse(log.undo_json) as UndoData
  const json = (v: unknown) => JSON.stringify(v)

  const inUse = await db
    .prepare(
      `SELECT COUNT(DISTINCT gegenstand_id) AS n FROM packlisten_eintraege
       WHERE mandant_id = ? AND gegenstand_id IN (SELECT value FROM json_each(?))`
    )
    .bind(mandantId, json(undo.items))
    .first<{ n: number }>()
  const keptInUse = Number(inUse?.n ?? 0)

  const stmts: D1PreparedStatement[] = []
  if (undo.items.length > 0) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM ausruestungsgegenstaende
           WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2))
             AND id NOT IN (SELECT gegenstand_id FROM packlisten_eintraege WHERE mandant_id = ?1)`
        )
        .bind(mandantId, json(undo.items))
    )
  }

  if (undo.updated.length > 0) {
    const set = SNAPSHOT_COLUMNS.map((c) => `${c} = json_extract(j.value, '$.row.${c}')`).join(', ')
    stmts.push(
      db
        .prepare(
          `UPDATE ausruestungsgegenstaende AS a SET ${set}, updated_at = datetime('now')
           FROM json_each(?) AS j WHERE a.id = json_extract(j.value, '$.id') AND a.mandant_id = ?`
        )
        .bind(json(undo.updated), mandantId)
    )
    const ids = json(undo.updated.map((s) => s.id))
    const restoreRel = (table: string, col: string, key: 'tags' | 'links' | 'mitreisende', withId: boolean) => {
      stmts.push(
        db
          .prepare(`DELETE FROM ${table} WHERE mandant_id = ? AND gegenstand_id IN (SELECT value FROM json_each(?))`)
          .bind(mandantId, ids)
      )
      const pairs = undo.updated.flatMap((s) => s[key].map((v) => ({ id: crypto.randomUUID(), g: s.id, v })))
      if (pairs.length === 0) return
      stmts.push(
        db
          .prepare(
            withId
              ? `INSERT INTO ${table} (id, gegenstand_id, ${col}, mandant_id)
                 SELECT json_extract(value, '$.id'), json_extract(value, '$.g'), json_extract(value, '$.v'), ?1
                 FROM json_each(?2)`
              : `INSERT OR IGNORE INTO ${table} (gegenstand_id, ${col}, mandant_id)
                 SELECT json_extract(value, '$.g'), json_extract(value, '$.v'), ?1 FROM json_each(?2)
                 WHERE EXISTS (
                   SELECT 1 FROM ${col === 'tag_id' ? 'tags' : 'mitreisende'} x
                   WHERE x.id = json_extract(value, '$.v') AND x.mandant_id = ?1
                 )`
          )
          .bind(mandantId, json(pairs))
      )
    }
    restoreRel('ausruestungsgegenstaende_tags', 'tag_id', 'tags', false)
    restoreRel('ausruestungsgegenstaende_links', 'url', 'links', true)
    restoreRel('ausruestungsgegenstaende_standard_mitreisende', 'mitreisender_id', 'mitreisende', false)
  }

  // Neue Stammdaten nur löschen, wenn nichts mehr darauf verweist
  if (undo.tags.length > 0) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM tags WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2))
             AND id NOT IN (SELECT tag_id FROM ausruestungsgegenstaende_tags WHERE mandant_id = ?1)`
        )
        .bind(mandantId, json(undo.tags))
    )
  }
  if (undo.tagKategorie) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM tag_kategorien WHERE id = ?1 AND mandant_id = ?2
             AND NOT EXISTS (SELECT 1 FROM tags WHERE tag_kategorie_id = ?1 AND mandant_id = ?2)`
        )
        .bind(undo.tagKategorie, mandantId)
    )
  }
  if (undo.kategorien.length > 0) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM kategorien WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2))
             AND id NOT IN (SELECT kategorie_id FROM ausruestungsgegenstaende WHERE mandant_id = ?1)
             AND id NOT IN (
               SELECT kategorie_id FROM packlisten_eintraege_temporaer WHERE mandant_id = ?1 AND kategorie_id IS NOT NULL
             )`
        )
        .bind(mandantId, json(undo.kategorien))
    )
  }
  if (undo.hauptkategorien.length > 0) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM hauptkategorien WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2))
             AND id NOT IN (SELECT hauptkategorie_id FROM kategorien WHERE mandant_id = ?1)`
        )
        .bind(mandantId, json(undo.hauptkategorien))
    )
  }
  if (undo.transportmittel.length > 0) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM transportmittel WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2))
             AND id NOT IN (SELECT transport_id FROM ausruestungsgegenstaende WHERE mandant_id = ?1 AND transport_id IS NOT NULL)
             AND id NOT IN (SELECT transport_id FROM packlisten_eintraege WHERE mandant_id = ?1 AND transport_id IS NOT NULL)`
        )
        .bind(mandantId, json(undo.transportmittel))
    )
  }
  stmts.push(
    db
      .prepare(`UPDATE ausruestung_importe SET rueckgaengig_am = datetime('now') WHERE id = ? AND mandant_id = ?`)
      .bind(importId, mandantId)
  )
  await db.batch(stmts)

  return {
    deleted: undo.items.length - keptInUse,
    keptInUse,
    restored: undo.updated.length,
  }
}
