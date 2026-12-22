-- App-weite Einstellungen als Schlüssel/Wert (#353), z. B. die erlaubten Absender
-- des Buchungsmail-Imports (`buchungsmail.erlaubte_absender`, JSON-Array).
-- Mandantenbezug folgt mit 2.0.0.
CREATE TABLE IF NOT EXISTS app_einstellungen (
  schluessel TEXT PRIMARY KEY,
  wert TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
