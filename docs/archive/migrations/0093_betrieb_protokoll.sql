-- Betriebsbereich (#410, Plan §8): Protokoll jeder Betreiber-Aktion.
--
-- Plattformtabelle: `mandant_id` nennt das betroffene Team (ohne Fremdschlüssel, damit Einträge
-- das Löschen eines Teams überdauern). `details` ist JSON (z. B. alter/neuer Name).
CREATE TABLE IF NOT EXISTS betrieb_protokoll (
  id TEXT PRIMARY KEY,
  zeit TEXT NOT NULL DEFAULT (datetime('now')),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  user_email TEXT,
  aktion TEXT NOT NULL,
  mandant_id TEXT,
  details TEXT
);
CREATE INDEX IF NOT EXISTS idx_betrieb_protokoll_zeit ON betrieb_protokoll (zeit DESC);
