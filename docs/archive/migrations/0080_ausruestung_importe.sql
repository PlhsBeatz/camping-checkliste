-- Ausrüstungsimport (#324): Protokoll je Import, damit ein kompletter Import
-- rückgängig gemacht werden kann. `undo_json` enthält die neu angelegten IDs
-- (Gegenstände, Kategorien, Transportmittel, Tags) und Schnappschüsse
-- aktualisierter Gegenstände.
CREATE TABLE IF NOT EXISTS ausruestung_importe (
  id TEXT PRIMARY KEY,
  quelle TEXT,
  anzahl_neu INTEGER NOT NULL DEFAULT 0,
  anzahl_aktualisiert INTEGER NOT NULL DEFAULT 0,
  undo_json TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  rueckgaengig_am TEXT
);

CREATE INDEX IF NOT EXISTS idx_ausruestung_importe_created_at
  ON ausruestung_importe (created_at DESC);
