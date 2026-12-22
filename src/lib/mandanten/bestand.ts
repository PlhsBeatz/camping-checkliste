/**
 * Team, dem die Bestandsdaten bei der Einführung der Mandanten gehören (#401,
 * `docs/archive/migrations/0083_mandanten_datenmodell.sql`). Bis die Datenschicht `mandant_id` selbst setzt (#403),
 * ist es der Default der Spalte `mandant_id` – solange darf kein zweites Team angelegt werden.
 */
export const BESTAND_MANDANT_ID = 'mandant_bestand'
