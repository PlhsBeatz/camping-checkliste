import type { BackupPreset } from './types'

/**
 * FK-sichere Reihenfolge für Export und Merge-Import.
 * Der Import leitet die tatsächliche Reihenfolge zusätzlich zur Laufzeit aus
 * `PRAGMA foreign_key_list` ab (siehe import-bundle.ts) – diese Liste ist dort nur Tiebreak
 * und Rückfall. Trotzdem aktuell halten: Eltern-Tabelle immer vor Kind-Tabelle, z. B.
 * transportmittel (→ mitreisenden_gruppe) vor hauptkategorien (pauschal_transport_id),
 * urlaube vor rastplaetze (entdeckt_urlaub_id), booking_import_pending vor urlaub_campingplatz_emails.
 */
export const BACKUP_TABLE_ORDER: string[] = [
  'mandanten',
  'mitreisenden_gruppe',
  'transportmittel',
  'hauptkategorien',
  'wohnwagen_katalog',
  'mitreisende',
  'tag_kategorien',
  'users',
  // Betreiber-Protokoll (#410): nur in der Plattform-Sicherung
  'betrieb_protokoll',
  'mandant_mitglieder',
  'kategorien',
  'tags',
  'campingplaetze',
  'packlisten_vorlagen',
  'einladungen',
  'mitreisende_berechtigungen',
  'ausruestungsgegenstaende',
  'transportmittel_festgewicht_manuell',
  'ausruestungsgegenstaende_links',
  'ausruestungsgegenstaende_standard_mitreisende',
  'ausruestungsgegenstaende_tags',
  'vorlagen_eintraege',
  'campingplatz_fotos',
  'urlaube',
  'rastplaetze',
  'urlaub_mitreisende',
  'urlaub_transportmittel',
  'urlaub_campingplaetze',
  'booking_import_pending',
  'urlaub_campingplatz_emails',
  'packlisten',
  'packlisten_eintraege_temporaer',
  'packlisten_eintraege',
  'packlisten_eintrag_mitreisende',
  'packlisten_eintrag_mitreisende_temporaer',
  'packlisten_eintrag_gruppen',
  'packlisten_eintrag_gruppen_temporaer',
  'campingplatz_routen_cache',
  'campingplatz_segment_routen_cache',
  'checklisten',
  'checklisten_kategorien',
  'checklisten_eintraege',
  'optimierungen',
  'optimierungen_links',
  'optimierungen_fotos',
  'faelligkeit_vorlagen',
  'faelligkeiten',
  'faelligkeiten_historie',
  'verbrauch_medien',
  'verbrauch_medien_ausruestung',
  'verbrauch_messungen',
  'verbrauch_ereignisse',
  'attention_snooze',
  'smart_vorschlaege',
  'packing_pattern_snapshot',
  'ausruestung_alternativgruppen',
  'ausruestung_alternativgruppe_items',
  'packliste_xor_ignoriert',
  'ai_call_cache',
]

/** Legacy-API: gleiche Tabellen wie equipment ∪ referenceStammdaten */
const REFERENCE_CORE = new Set([
  'hauptkategorien',
  'kategorien',
  'transportmittel',
  'transportmittel_festgewicht_manuell',
  'wohnwagen_katalog',
  'tag_kategorien',
  'tags',
  'mitreisenden_gruppe',
  'mitreisende',
  'ausruestungsgegenstaende',
  'ausruestungsgegenstaende_links',
  'ausruestungsgegenstaende_standard_mitreisende',
  'ausruestungsgegenstaende_tags',
  'ausruestung_alternativgruppen',
  'ausruestung_alternativgruppe_items',
  'packlisten_vorlagen',
  'vorlagen_eintraege',
])

/** Nur Ausrüstungs-Inventar und direkte Verknüpfungen (Lebensdauer-Spalten via SELECT *) */
const EQUIPMENT_REF = new Set([
  'ausruestungsgegenstaende',
  'ausruestungsgegenstaende_links',
  'ausruestungsgegenstaende_standard_mitreisende',
  'ausruestungsgegenstaende_tags',
  'ausruestung_alternativgruppen',
  'ausruestung_alternativgruppe_items',
])

/** Pack-/Organisations-Stamm ohne Ausrüstungs-Inventar */
const REFERENCE_STAMMDATEN = new Set([
  'hauptkategorien',
  'kategorien',
  'transportmittel',
  'transportmittel_festgewicht_manuell',
  'wohnwagen_katalog',
  'tag_kategorien',
  'tags',
  'mitreisenden_gruppe',
  'mitreisende',
  'packlisten_vorlagen',
  'vorlagen_eintraege',
])

const VACATIONS = new Set([
  'urlaube',
  'rastplaetze',
  'urlaub_mitreisende',
  'urlaub_transportmittel',
  'urlaub_campingplaetze',
  'booking_import_pending',
  'urlaub_campingplatz_emails',
  'packlisten',
  'packlisten_eintraege',
  'packlisten_eintrag_mitreisende',
  'packlisten_eintraege_temporaer',
  'packlisten_eintrag_mitreisende_temporaer',
  'packlisten_eintrag_gruppen',
  'packlisten_eintrag_gruppen_temporaer',
  'packliste_xor_ignoriert',
])

const PLACES = new Set([
  'campingplaetze',
  'campingplatz_fotos',
  'urlaub_campingplaetze',
  'campingplatz_segment_routen_cache',
])
const TOOLS = new Set([
  'checklisten',
  'checklisten_kategorien',
  'checklisten_eintraege',
  'optimierungen',
  'optimierungen_links',
  'optimierungen_fotos',
  'attention_snooze',
  'smart_vorschlaege',
  'packing_pattern_snapshot',
])

/** Wartung & Verbrauch (Fälligkeiten, Vorlagen, Historie, Medien, Messungen) */
export const WARTUNG_TABLES = new Set([
  'faelligkeit_vorlagen',
  'faelligkeiten',
  'faelligkeiten_historie',
  'verbrauch_medien',
  'verbrauch_medien_ausruestung',
  'verbrauch_messungen',
  'verbrauch_ereignisse',
])
export const AUTH_TABLES = new Set([
  'mandanten',
  'users',
  'betrieb_protokoll',
  'mandant_mitglieder',
  'einladungen',
  'mitreisende_berechtigungen',
  'campingplatz_routen_cache',
])

/**
 * Primärschlüssel-Spalten pro Tabelle: Dedupe beim Export und Konfliktziel des UPSERT beim Import
 * (alles außer `['id']`, siehe import-bundle.ts). Muss dem PRIMARY KEY im Schema entsprechen –
 * prüft `src/lib/__tests__/backup-tabellen.test.ts`.
 */
export const PK_PARTS: Record<string, string[]> = {
  hauptkategorien: ['id'],
  transportmittel: ['id'],
  wohnwagen_katalog: ['id'],
  mitreisenden_gruppe: ['id'],
  mitreisende: ['id'],
  tag_kategorien: ['id'],
  users: ['id'],
  betrieb_protokoll: ['id'],
  mandanten: ['id'],
  mandant_mitglieder: ['user_id', 'mandant_id'],
  kategorien: ['id'],
  tags: ['id'],
  campingplaetze: ['id'],
  packlisten_vorlagen: ['id'],
  einladungen: ['id'],
  mitreisende_berechtigungen: ['mitreisender_id', 'berechtigung'],
  ausruestungsgegenstaende: ['id'],
  transportmittel_festgewicht_manuell: ['id'],
  ausruestungsgegenstaende_links: ['id'],
  ausruestungsgegenstaende_standard_mitreisende: ['gegenstand_id', 'mitreisender_id'],
  ausruestungsgegenstaende_tags: ['gegenstand_id', 'tag_id'],
  vorlagen_eintraege: ['vorlage_id', 'gegenstand_id'],
  campingplatz_fotos: ['id'],
  urlaube: ['id'],
  rastplaetze: ['id'],
  urlaub_mitreisende: ['urlaub_id', 'mitreisender_id'],
  urlaub_transportmittel: ['urlaub_id', 'transport_id'],
  urlaub_campingplaetze: ['id'],
  urlaub_campingplatz_emails: ['id'],
  booking_import_pending: ['id'],
  packlisten: ['id'],
  packlisten_eintraege_temporaer: ['id'],
  packlisten_eintraege: ['id'],
  packlisten_eintrag_mitreisende: ['packlisten_eintrag_id', 'mitreisender_id'],
  packlisten_eintrag_mitreisende_temporaer: ['packlisten_eintrag_id', 'mitreisender_id'],
  packlisten_eintrag_gruppen: ['id'],
  packlisten_eintrag_gruppen_temporaer: ['id'],
  packliste_xor_ignoriert: ['packliste_id', 'gruppe_id'],
  campingplatz_routen_cache: ['user_id', 'campingplatz_id'],
  campingplatz_segment_routen_cache: ['from_campingplatz_id', 'to_campingplatz_id'],
  checklisten: ['id'],
  checklisten_kategorien: ['id'],
  checklisten_eintraege: ['id'],
  optimierungen: ['id'],
  optimierungen_links: ['id'],
  optimierungen_fotos: ['id'],
  faelligkeit_vorlagen: ['id'],
  faelligkeiten: ['id'],
  faelligkeiten_historie: ['id'],
  verbrauch_medien: ['id'],
  verbrauch_medien_ausruestung: ['medium_id', 'equipment_id'],
  verbrauch_messungen: ['id'],
  verbrauch_ereignisse: ['id'],
  attention_snooze: ['mandant_id', 'item_key'],
  smart_vorschlaege: ['id'],
  packing_pattern_snapshot: ['mandant_id', 'id'],
  ausruestung_alternativgruppen: ['id'],
  ausruestung_alternativgruppe_items: ['gruppe_id', 'gegenstand_id'],
  ai_call_cache: ['cache_key'],
}

export function rowKey(table: string, row: Record<string, unknown>): string {
  const parts = PK_PARTS[table]
  if (!parts) return JSON.stringify(row)
  return parts.map((p) => String(row[p] ?? '')).join('\0')
}

export function tablesForPreset(p: BackupPreset): Set<string> {
  switch (p) {
    case 'referenceCore':
      return REFERENCE_CORE
    case 'equipment':
      return EQUIPMENT_REF
    case 'referenceStammdaten':
      return REFERENCE_STAMMDATEN
    case 'vacations':
      return VACATIONS
    case 'places':
      return PLACES
    case 'toolsChecklists':
      return TOOLS
    case 'wartung':
      return WARTUNG_TABLES
    case 'auth':
      return AUTH_TABLES
  }
}

/** Keine presets = Komplett (alle Tabellen) */
export function mergePresetTables(presets: BackupPreset[] | undefined): Set<string> {
  const s = new Set<string>()
  if (!presets?.length) {
    BACKUP_TABLE_ORDER.forEach((t) => s.add(t))
    return s
  }
  for (const p of presets) {
    tablesForPreset(p).forEach((t) => s.add(t))
  }
  return s
}

export function topologicalTableList(selected: Set<string>): string[] {
  return BACKUP_TABLE_ORDER.filter((t) => selected.has(t))
}

export function domainLabelsForPresets(presets: BackupPreset[] | undefined): string[] {
  if (!presets?.length) return ['full']
  return [...presets]
}

/**
 * Nicht Teil der Datensicherung eines Teams (#407): Konten, Teams, Mitgliedschaften und Einladungen
 * gehören zur Plattform (Wiederherstellung über alle Teams folgt mit dem Betreiber, #410);
 * Wohnwagen-Katalog und Caches sind teamübergreifend. Alle übrigen Tabellen tragen `mandant_id`.
 */
export const NICHT_IN_TEAM_SICHERUNG: ReadonlySet<string> = new Set([
  'mandanten',
  'users',
  'betrieb_protokoll',
  'mandant_mitglieder',
  'einladungen',
  'wohnwagen_katalog',
  'campingplatz_routen_cache',
  'campingplatz_segment_routen_cache',
  'ai_call_cache',
])

/**
 * Wessen Daten eine Sicherung umfasst: ein Team (Routen der App, #407) oder die ganze Plattform
 * (tägliches Backup per Cron; später Wiederherstellung durch den Betreiber, #410).
 */
export type Sicherungsbereich = { mandantId: string } | 'plattform'

/** Tabellen der Team-Sicherung in FK-sicherer Reihenfolge */
export const TEAM_SICHERUNG_TABELLEN: readonly string[] = BACKUP_TABLE_ORDER.filter(
  (t) => !NICHT_IN_TEAM_SICHERUNG.has(t)
)

/**
 * Nur Daten des Teams: Tabellen außerhalb der Team-Sicherung entfernen, Zeilen anderer Teams
 * verwerfen. Letzte Absicherung von Export und Import – auch wenn eine Abfrage oder Datei mehr liefert.
 */
export function nurDatenDesTeams(
  data: Record<string, Record<string, unknown>[]>,
  mandantId: string
): Record<string, Record<string, unknown>[]> {
  const out: Record<string, Record<string, unknown>[]> = {}
  for (const [table, rows] of Object.entries(data)) {
    if (!TEAM_SICHERUNG_TABELLEN.includes(table) || !Array.isArray(rows)) continue
    out[table] = rows.filter((r) => !!r && typeof r === 'object' && r.mandant_id === mandantId)
  }
  return out
}
