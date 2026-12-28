/**
 * Mehrfachbearbeitung der Ausrüstung: mehrere Gegenstände in **einem** D1-Batch ändern, löschen und
 * eine Löschung rückgängig machen.
 *
 * Free Tier: ID-Listen laufen als ein JSON-Parameter über `json_each` (max. 100 Binds je Statement) –
 * die Zahl der Statements hängt damit nicht von der Zahl der Gegenstände ab.
 * Mandantentrennung: fremde Gegenstände gelten als unbekannt; fremde Kategorien, Transportmittel,
 * Tags und Mitreisende lehnen die ganze Änderung ab.
 */
import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { todayInAppTimezone } from '@/lib/app-timezone'
import type { BulkEquipmentPatch } from '@/lib/bulk-equipment'
import {
  EQUIPMENT_STATUS_AUSGEMUSTERT,
  EQUIPMENT_STATUS_FEST_INSTALLIERT,
  getEquipmentStatusFieldLocks,
} from '@/lib/equipment-form'

/** Bewusst abgelehnte Änderung (400) */
export class BulkEquipmentError extends Error {}

/** Status, bei denen „Standard“, „Gepackt für“ und Tags gesperrt sind (`getEquipmentStatusFieldLocks`) */
const GESPERRT = `('${EQUIPMENT_STATUS_FEST_INSTALLIERT}', '${EQUIPMENT_STATUS_AUSGEMUSTERT}')`

function eindeutig(ids: string[] | undefined): string[] {
  return [...new Set(ids ?? [])]
}

/** Prüft Verweise und liefert die Zahl der im Team vorhandenen Gegenstände */
async function pruefePatch(
  db: D1Database,
  mandantId: string,
  idsJson: string,
  patch: BulkEquipmentPatch
): Promise<number> {
  const tags = eindeutig([...(patch.tags_add ?? []), ...(patch.tags_remove ?? [])])
  const personen = eindeutig(patch.standard_mitreisende)
  const r = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM ausruestungsgegenstaende
           WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2))) AS gegenstaende,
         (SELECT COUNT(*) FROM kategorien WHERE mandant_id = ?1 AND id = ?3) AS kategorie,
         (SELECT COUNT(*) FROM transportmittel WHERE mandant_id = ?1 AND id = ?4) AS transport,
         (SELECT COUNT(*) FROM tags WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?5))) AS tags,
         (SELECT COUNT(*) FROM mitreisende WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?6))) AS personen,
         (SELECT COUNT(*) FROM ausruestungsgegenstaende
           WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2))
             AND COALESCE(?7, status) = '${EQUIPMENT_STATUS_FEST_INSTALLIERT}'
             AND (CASE WHEN ?8 = 1 THEN ?4 ELSE transport_id END) IS NULL) AS ohne_transport`
    )
    .bind(
      mandantId,
      idsJson,
      patch.kategorie_id ?? null,
      patch.transport_id ?? null,
      JSON.stringify(tags),
      JSON.stringify(personen),
      patch.status ?? null,
      patch.transport_id !== undefined ? 1 : 0
    )
    .first<Record<'gegenstaende' | 'kategorie' | 'transport' | 'tags' | 'personen' | 'ohne_transport', number>>()
  if (!r) throw new Error('Prüfung der Mehrfachbearbeitung ohne Ergebnis')

  if (patch.kategorie_id !== undefined && r.kategorie === 0) {
    throw new BulkEquipmentError('Kategorie nicht gefunden')
  }
  if (patch.transport_id && r.transport === 0) throw new BulkEquipmentError('Transportmittel nicht gefunden')
  if (r.tags !== tags.length) throw new BulkEquipmentError('Tag nicht gefunden')
  if (r.personen !== personen.length) throw new BulkEquipmentError('Mitreisende nicht gefunden')
  if (r.ohne_transport > 0) {
    throw new BulkEquipmentError('Fest installierte Gegenstände brauchen ein Transportmittel')
  }
  return r.gegenstaende
}

/**
 * Gewählte Felder mehrerer Gegenstände ändern (alles oder nichts). Gesperrte Felder ausgemusterter bzw.
 * fest installierter Gegenstände bleiben unverändert; ein Statuswechsel setzt sie zurück wie im
 * Einzelformular. Gibt die Zahl der geänderten Gegenstände zurück.
 */
export async function bulkUpdateEquipment(
  db: D1Database,
  mandantId: string,
  ids: string[],
  patch: BulkEquipmentPatch,
  opts?: { faelligkeitenArchivieren?: boolean }
): Promise<number> {
  const idsJson = JSON.stringify(eindeutig(ids))
  const gefunden = await pruefePatch(db, mandantId, idsJson, patch)
  if (gefunden === 0) return 0

  const { status } = patch
  /** Sperren durch den neuen Status; ohne Statuswechsel entscheidet der Status jeder Zeile */
  const sperren = status !== undefined ? getEquipmentStatusFieldLocks(status) : null
  const wirdFest = status === EQUIPMENT_STATUS_FEST_INSTALLIERT
  const wirdAusgemustert = status === EQUIPMENT_STATUS_AUSGEMUSTERT

  const stmts: D1PreparedStatement[] = []
  if (wirdAusgemustert && opts?.faelligkeitenArchivieren) {
    // Vor dem Statuswechsel: nur Gegenstände, die jetzt erst ausgemustert werden
    stmts.push(
      db
        .prepare(
          `UPDATE faelligkeiten SET is_archived = 1
           WHERE mandant_id = ?1 AND is_archived = 0 AND equipment_id IN (
             SELECT id FROM ausruestungsgegenstaende
             WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2)) AND status != ?3
           )`
        )
        .bind(mandantId, idsJson, EQUIPMENT_STATUS_AUSGEMUSTERT)
    )
  }

  const felder: string[] = []
  const werte: (string | number | null)[] = []
  const setze = (ausdruck: string, ...binds: (string | number | null)[]) => {
    felder.push(ausdruck)
    werte.push(...binds)
  }
  /** Feld nur dort setzen, wo es der Status zulässt; `gesperrt` kommt vom neuen Status, falls gewählt */
  const setzeWennErlaubt = (spalte: string, wert: string | number, sperrStatus: string, gesperrt?: boolean) => {
    if (gesperrt) return
    if (sperren) setze(`${spalte} = ?`, wert)
    else setze(`${spalte} = CASE WHEN status IN ${sperrStatus} THEN ${spalte} ELSE ? END`, wert)
  }

  if (patch.kategorie_id !== undefined) setze('kategorie_id = ?', patch.kategorie_id)
  if (patch.transport_id !== undefined) setze('transport_id = ?', patch.transport_id)
  if (status !== undefined) {
    setze('status = ?', status)
    if (wirdAusgemustert) {
      // Schon ausgemusterte behalten ihr Datum
      setze(
        'ausgemustert_am = CASE WHEN status = ? THEN COALESCE(ausgemustert_am, ?) ELSE ? END',
        EQUIPMENT_STATUS_AUSGEMUSTERT,
        todayInAppTimezone(),
        todayInAppTimezone()
      )
    } else {
      setze('ausgemustert_am = NULL')
    }
  }
  if (wirdFest) {
    setze(`is_standard = 1, erst_abreisetag_gepackt = 0, mitreisenden_typ = 'pauschal'`)
  } else if (wirdAusgemustert) {
    setze('is_standard = 0')
  }
  if (patch.is_standard !== undefined) {
    setzeWennErlaubt('is_standard', patch.is_standard ? 1 : 0, GESPERRT, sperren?.standardLocked)
  }
  if (patch.erst_abreisetag_gepackt !== undefined) {
    setzeWennErlaubt(
      'erst_abreisetag_gepackt',
      patch.erst_abreisetag_gepackt ? 1 : 0,
      `('${EQUIPMENT_STATUS_FEST_INSTALLIERT}')`,
      sperren?.erstAbreisetagLocked
    )
  }
  if (patch.mitreisenden_typ !== undefined) {
    setzeWennErlaubt('mitreisenden_typ', patch.mitreisenden_typ, GESPERRT, sperren?.gepacktFuerLocked)
  }
  if (felder.length > 0) {
    stmts.push(
      db
        .prepare(
          `UPDATE ausruestungsgegenstaende SET ${felder.join(', ')}
           WHERE mandant_id = ? AND id IN (SELECT value FROM json_each(?))`
        )
        .bind(...werte, mandantId, idsJson)
    )
  }

  // Zuordnungen – der Status in der Tabelle ist hier schon der neue
  if (sperren?.tagsLocked) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM ausruestungsgegenstaende_tags
           WHERE mandant_id = ? AND gegenstand_id IN (SELECT value FROM json_each(?))`
        )
        .bind(mandantId, idsJson)
    )
  } else {
    const entfernen = eindeutig(patch.tags_remove)
    if (entfernen.length > 0) {
      stmts.push(
        db
          .prepare(
            `DELETE FROM ausruestungsgegenstaende_tags
             WHERE mandant_id = ?1 AND tag_id IN (SELECT value FROM json_each(?3)) AND gegenstand_id IN (
               SELECT id FROM ausruestungsgegenstaende
               WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2)) AND status NOT IN ${GESPERRT}
             )`
          )
          .bind(mandantId, idsJson, JSON.stringify(entfernen))
      )
    }
    const hinzu = eindeutig(patch.tags_add)
    if (hinzu.length > 0) {
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO ausruestungsgegenstaende_tags (gegenstand_id, tag_id, mandant_id)
             SELECT a.id, t.id, a.mandant_id
             FROM ausruestungsgegenstaende a JOIN tags t ON t.mandant_id = a.mandant_id
             WHERE a.mandant_id = ?1 AND a.id IN (SELECT value FROM json_each(?2)) AND a.status NOT IN ${GESPERRT}
               AND t.id IN (SELECT value FROM json_each(?3))`
          )
          .bind(mandantId, idsJson, JSON.stringify(hinzu))
      )
    }
  }

  const personenNeu = patch.mitreisenden_typ === 'ausgewaehlte' && patch.standard_mitreisende !== undefined
  if (wirdFest || (personenNeu && !sperren?.gepacktFuerLocked)) {
    stmts.push(
      db
        .prepare(
          `DELETE FROM ausruestungsgegenstaende_standard_mitreisende
           WHERE mandant_id = ?1 AND gegenstand_id IN (
             SELECT id FROM ausruestungsgegenstaende
             WHERE mandant_id = ?1 AND id IN (SELECT value FROM json_each(?2))
               AND (?3 = 1 OR status NOT IN ${GESPERRT})
           )`
        )
        .bind(mandantId, idsJson, wirdFest ? 1 : 0)
    )
    if (!wirdFest) {
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id, mandant_id)
             SELECT a.id, m.id, a.mandant_id
             FROM ausruestungsgegenstaende a JOIN mitreisende m ON m.mandant_id = a.mandant_id
             WHERE a.mandant_id = ?1 AND a.id IN (SELECT value FROM json_each(?2)) AND a.status NOT IN ${GESPERRT}
               AND m.id IN (SELECT value FROM json_each(?3))`
          )
          .bind(mandantId, idsJson, JSON.stringify(eindeutig(patch.standard_mitreisende)))
      )
    }
  }

  if (stmts.length > 0) await db.batch(stmts)
  return gefunden
}

// ---------------------------------------------------------------------------
// Löschen und Rückgängig
// ---------------------------------------------------------------------------

interface GesicherteTabelle {
  tabelle: string
  /** Alle Spalten außer `mandant_id` – der Test `equipment-bulk.test.ts` gleicht sie mit dem Schema ab */
  spalten: readonly string[]
  /** Spalte mit der Gegenstands-ID; bei `ueberEintrag` hängt die Zeile an einem Packlisten-Eintrag */
  gegenstand: string
  ueberEintrag?: true
  /** Ohne diese Zeilen (im selben Team) wird nicht wiederhergestellt – z. B. Packliste inzwischen gelöscht */
  eltern: readonly (readonly [spalte: string, tabelle: string])[]
}

/** Reihenfolge = Reihenfolge beim Wiederherstellen (Eltern vor Kindern) */
export const GESICHERTE_TABELLEN: readonly GesicherteTabelle[] = [
  {
    tabelle: 'ausruestungsgegenstaende',
    gegenstand: 'id',
    spalten: [
      'id', 'was', 'kategorie_id', 'transport_id', 'einzelgewicht', 'standard_anzahl', 'status', 'details',
      'created_at', 'updated_at', 'mitreisenden_typ', 'is_standard', 'erst_abreisetag_gepackt',
      'in_pauschale_inbegriffen', 'mengenregel', 'anschaffungsdatum', 'ausgemustert_am', 'ersetzt_durch_id',
      'katalog_artikel_id',
    ],
    eltern: [['kategorie_id', 'kategorien']],
  },
  {
    tabelle: 'ausruestungsgegenstaende_links',
    gegenstand: 'gegenstand_id',
    spalten: ['id', 'gegenstand_id', 'url', 'created_at'],
    eltern: [['gegenstand_id', 'ausruestungsgegenstaende']],
  },
  {
    tabelle: 'ausruestungsgegenstaende_tags',
    gegenstand: 'gegenstand_id',
    spalten: ['gegenstand_id', 'tag_id'],
    eltern: [['gegenstand_id', 'ausruestungsgegenstaende'], ['tag_id', 'tags']],
  },
  {
    tabelle: 'ausruestungsgegenstaende_standard_mitreisende',
    gegenstand: 'gegenstand_id',
    spalten: ['gegenstand_id', 'mitreisender_id', 'created_at'],
    eltern: [['gegenstand_id', 'ausruestungsgegenstaende'], ['mitreisender_id', 'mitreisende']],
  },
  {
    tabelle: 'vorlagen_eintraege',
    gegenstand: 'gegenstand_id',
    spalten: ['vorlage_id', 'gegenstand_id', 'anzahl', 'created_at'],
    eltern: [['gegenstand_id', 'ausruestungsgegenstaende'], ['vorlage_id', 'packlisten_vorlagen']],
  },
  {
    tabelle: 'ausruestung_alternativgruppe_items',
    gegenstand: 'gegenstand_id',
    spalten: ['gruppe_id', 'gegenstand_id', 'option_index'],
    eltern: [['gegenstand_id', 'ausruestungsgegenstaende'], ['gruppe_id', 'ausruestung_alternativgruppen']],
  },
  {
    tabelle: 'verbrauch_medien_ausruestung',
    gegenstand: 'equipment_id',
    spalten: ['medium_id', 'equipment_id', 'created_at'],
    eltern: [['equipment_id', 'ausruestungsgegenstaende'], ['medium_id', 'verbrauch_medien']],
  },
  {
    tabelle: 'packlisten_eintraege',
    gegenstand: 'gegenstand_id',
    spalten: [
      'id', 'packliste_id', 'gegenstand_id', 'anzahl', 'gepackt', 'bemerkung', 'created_at', 'updated_at',
      'transport_id', 'gepackt_vorgemerkt', 'gepackt_vorgemerkt_durch', 'pauschal_gruppen_modus',
      'verantwortliche_gruppe_id', 'einzelgewicht_override',
    ],
    eltern: [['gegenstand_id', 'ausruestungsgegenstaende'], ['packliste_id', 'packlisten']],
  },
  {
    tabelle: 'packlisten_eintrag_mitreisende',
    gegenstand: 'gegenstand_id',
    ueberEintrag: true,
    spalten: [
      'packlisten_eintrag_id', 'mitreisender_id', 'created_at', 'gepackt', 'anzahl', 'gepackt_vorgemerkt',
      'transport_id', 'einzelgewicht_override',
    ],
    eltern: [['packlisten_eintrag_id', 'packlisten_eintraege'], ['mitreisender_id', 'mitreisende']],
  },
  {
    tabelle: 'packlisten_eintrag_gruppen',
    gegenstand: 'gegenstand_id',
    ueberEintrag: true,
    spalten: [
      'id', 'packlisten_eintrag_id', 'gruppe_id', 'gepackt', 'gepackt_vorgemerkt', 'gepackt_vorgemerkt_durch',
      'anzahl', 'created_at', 'updated_at',
    ],
    eltern: [['packlisten_eintrag_id', 'packlisten_eintraege'], ['gruppe_id', 'mitreisenden_gruppe']],
  },
]

/** Zeilen bleiben beim Löschen erhalten, nur ihr Verweis wird geleert (ON DELETE SET NULL) */
export const GELEERTE_VERWEISE = ['faelligkeiten', 'verbrauch_messungen'] as const

/** Zeile als JSON-Objekt. D1 erlaubt 32 Argumente je Funktion – mehr Spalten werden zusammengesetzt. */
function zeileAlsJson(alias: string, spalten: readonly string[]): string {
  const objekte: string[] = []
  for (let i = 0; i < spalten.length; i += 15) {
    objekte.push(`json_object(${spalten.slice(i, i + 15).map((s) => `'${s}', ${alias}.${s}`).join(', ')})`)
  }
  // json_patch lässt NULL-Werte weg – beim Lesen ergibt json_extract dafür wieder NULL
  return objekte.reduce((a, b) => `json_patch(${a}, ${b})`)
}

function sichernStatement(
  db: D1Database,
  mandantId: string,
  loeschungId: string,
  idsJson: string,
  t: Pick<GesicherteTabelle, 'tabelle' | 'spalten' | 'gegenstand' | 'ueberEintrag'>
): D1PreparedStatement {
  const quelle = t.ueberEintrag
    ? `packlisten_eintraege g JOIN ${t.tabelle} x ON x.packlisten_eintrag_id = g.id AND x.mandant_id = g.mandant_id`
    : `${t.tabelle} g`
  return db
    .prepare(
      `INSERT OR IGNORE INTO ausruestung_loeschungen (mandant_id, loeschung_id, tabelle, gegenstand_id, zeilen_json)
       SELECT g.mandant_id, ?2, '${t.tabelle}', g.${t.gegenstand}, json_group_array(${zeileAlsJson(t.ueberEintrag ? 'x' : 'g', t.spalten)})
       FROM ${quelle}
       WHERE g.mandant_id = ?1 AND g.${t.gegenstand} IN (SELECT value FROM json_each(?3))
       GROUP BY g.${t.gegenstand}`
    )
    .bind(mandantId, loeschungId, idsJson)
}

/** Laufende und kommende Urlaube, auf deren Packliste die Gegenstände stehen (für den Echtzeit-Abgleich) */
function urlaubeStatement(db: D1Database, mandantId: string, idsJson: string): D1PreparedStatement {
  return db
    .prepare(
      `SELECT DISTINCT p.urlaub_id AS id
       FROM packlisten_eintraege pe
       JOIN packlisten p ON p.id = pe.packliste_id AND p.mandant_id = pe.mandant_id
       JOIN urlaube u ON u.id = p.urlaub_id AND u.mandant_id = p.mandant_id
       WHERE pe.mandant_id = ?1 AND pe.gegenstand_id IN (SELECT value FROM json_each(?2))
         AND substr(COALESCE(u.enddatum, u.startdatum), 1, 10) >= ?3`
    )
    .bind(mandantId, idsJson, todayInAppTimezone())
}

function idsAus(ergebnis: { results?: unknown[] } | undefined): string[] {
  return ((ergebnis?.results ?? []) as { id: string }[]).map((r) => r.id)
}

/**
 * Mehrere Gegenstände löschen – wie beim einzelnen Löschen samt ihrer Einträge auf allen Packlisten.
 * Vorher wird alles unter `loeschungId` (vom Client) gesichert, damit „Rückgängig“ auch aus der
 * Offline-Warteschlange funktioniert. Schon gelöschte oder fremde IDs werden übergangen.
 */
export async function bulkDeleteEquipment(
  db: D1Database,
  mandantId: string,
  ids: string[],
  loeschungId: string
): Promise<{ geloescht: number; urlaubIds: string[] }> {
  const idsJson = JSON.stringify(eindeutig(ids))
  const [vorhanden, urlaube] = await db.batch([
    db
      .prepare(
        'SELECT id FROM ausruestungsgegenstaende WHERE mandant_id = ? AND id IN (SELECT value FROM json_each(?))'
      )
      .bind(mandantId, idsJson),
    urlaubeStatement(db, mandantId, idsJson),
  ])
  const geloescht = idsAus(vorhanden).length
  if (geloescht === 0) return { geloescht: 0, urlaubIds: [] }

  await db.batch([
    db
      .prepare(`DELETE FROM ausruestung_loeschungen WHERE mandant_id = ? AND created_at < datetime('now', '-7 days')`)
      .bind(mandantId),
    ...GESICHERTE_TABELLEN.map((t) => sichernStatement(db, mandantId, loeschungId, idsJson, t)),
    ...GELEERTE_VERWEISE.map((tabelle) =>
      sichernStatement(db, mandantId, loeschungId, idsJson, { tabelle, spalten: ['id'], gegenstand: 'equipment_id' })
    ),
    db
      .prepare(
        'DELETE FROM packlisten_eintraege WHERE mandant_id = ? AND gegenstand_id IN (SELECT value FROM json_each(?))'
      )
      .bind(mandantId, idsJson),
    db
      .prepare(
        'DELETE FROM ausruestungsgegenstaende WHERE mandant_id = ? AND id IN (SELECT value FROM json_each(?))'
      )
      .bind(mandantId, idsJson),
  ])
  return { geloescht, urlaubIds: idsAus(urlaube) }
}

/**
 * Löschung rückgängig machen. Was inzwischen fehlt (Kategorie, Packliste, Tag …), bleibt weg; ein
 * gelöschtes Transportmittel wird geleert. Wiederholte Aufrufe finden nichts mehr und tun nichts.
 */
export async function bulkRestoreEquipment(
  db: D1Database,
  mandantId: string,
  loeschungId: string
): Promise<{ wiederhergestellt: number; urlaubIds: string[] }> {
  const { results } = await db
    .prepare(
      `SELECT gegenstand_id AS id FROM ausruestung_loeschungen
       WHERE mandant_id = ? AND loeschung_id = ? AND tabelle = 'ausruestungsgegenstaende'`
    )
    .bind(mandantId, loeschungId)
    .all<{ id: string }>()
  const idsJson = JSON.stringify(idsAus({ results }))
  if (idsJson === '[]') return { wiederhergestellt: 0, urlaubIds: [] }

  const feld = (spalte: string) => `json_extract(z.value, '$.${spalte}')`
  const einfuegen = GESICHERTE_TABELLEN.map((t) => {
    const werte = t.spalten.map((s) =>
      t.tabelle === 'ausruestungsgegenstaende' && s === 'transport_id'
        ? `(SELECT tm.id FROM transportmittel tm WHERE tm.id = ${feld(s)} AND tm.mandant_id = ?1)`
        : feld(s)
    )
    const eltern = t.eltern.map(
      ([spalte, tabelle]) =>
        `AND EXISTS (SELECT 1 FROM ${tabelle} e WHERE e.id = ${feld(spalte)} AND e.mandant_id = ?1)`
    )
    return db
      .prepare(
        `INSERT OR IGNORE INTO ${t.tabelle} (mandant_id, ${t.spalten.join(', ')})
         SELECT l.mandant_id, ${werte.join(', ')}
         FROM ausruestung_loeschungen l, json_each(l.zeilen_json) z
         WHERE l.mandant_id = ?1 AND l.loeschung_id = ?2 AND l.tabelle = '${t.tabelle}' ${eltern.join(' ')}`
      )
      .bind(mandantId, loeschungId)
  })
  const verweise = GELEERTE_VERWEISE.map((tabelle) =>
    db
      .prepare(
        `UPDATE ${tabelle} SET equipment_id = s.gegenstand_id
         FROM (
           SELECT l.gegenstand_id, json_extract(z.value, '$.id') AS zeile_id
           FROM ausruestung_loeschungen l, json_each(l.zeilen_json) z
           WHERE l.mandant_id = ?1 AND l.loeschung_id = ?2 AND l.tabelle = '${tabelle}'
             AND EXISTS (SELECT 1 FROM ausruestungsgegenstaende a WHERE a.id = l.gegenstand_id AND a.mandant_id = ?1)
         ) s
         WHERE ${tabelle}.id = s.zeile_id AND ${tabelle}.mandant_id = ?1 AND ${tabelle}.equipment_id IS NULL`
      )
      .bind(mandantId, loeschungId)
  )

  const ergebnisse = await db.batch([
    ...einfuegen,
    ...verweise,
    db
      .prepare('DELETE FROM ausruestung_loeschungen WHERE mandant_id = ? AND loeschung_id = ?')
      .bind(mandantId, loeschungId),
    db
      .prepare(
        'SELECT id FROM ausruestungsgegenstaende WHERE mandant_id = ? AND id IN (SELECT value FROM json_each(?))'
      )
      .bind(mandantId, idsJson),
    urlaubeStatement(db, mandantId, idsJson),
  ])
  return { wiederhergestellt: idsAus(ergebnisse.at(-2)).length, urlaubIds: idsAus(ergebnisse.at(-1)) }
}
