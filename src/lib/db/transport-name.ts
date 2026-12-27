/**
 * Name eines Transportmittels (Migration 0099): Sichtbar ist `anzeigename`, eindeutig je Team.
 * `transportmittel.name` ist noch global UNIQUE und deshalb nur ein technischer Wert – bei neuen
 * Fahrzeugen die ID. Ältere Zeilen ohne `anzeigename` tragen ihren sichtbaren Namen weiter in `name`.
 */

/** Sichtbarer Name in SQL; die Tabelle `transportmittel` muss den Alias `t` haben */
export const TRANSPORT_NAME_SQL = 'COALESCE(t.anzeigename, t.name)'

/**
 * Zeile aus einer Datensicherung: Der Name wandert nach `anzeigename`, `name` wird die ID. Sonst
 * scheitert der Import, wenn ein anderes Team ein Fahrzeug gleichen Namens hat (auch Sicherungen
 * von vor 0099, die `anzeigename` nicht kennen).
 */
export function transportZeileFuerImport(row: Record<string, unknown>): Record<string, unknown> {
  if (typeof row.id !== 'string' || !row.id) return row
  const anzeigename = row.anzeigename ?? row.name
  if (anzeigename == null) return row
  return { ...row, name: row.id, anzeigename }
}
