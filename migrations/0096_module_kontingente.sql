-- Module je Team und Kontingente für Fremd-APIs (#255, Plan §7/§10, Schritt 21).
--
-- mandant_module: Inhaber schaltet freigegebene Module ein (`aktiv`), der Betreiber kann ein Modul
--   sperren (`gesperrt`). Keine Zeile = aus – neue Teams starten mit Packliste und Urlauben (Kern, immer an).
-- api_kontingente: monatliche Obergrenzen je Team und Modul mit Fremd-API (Aufrufe bzw. Kosten in
--   Millionstel USD); NULL = ohne Grenze. Gezählt wird über `api_nutzung`.
--
-- Bestehende Teams behalten alle Module (kein Funktionsverlust durch das Update).
CREATE TABLE IF NOT EXISTS mandant_module (
  mandant_id TEXT NOT NULL,
  modul TEXT NOT NULL,
  aktiv INTEGER NOT NULL DEFAULT 0,
  gesperrt INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, modul)
);

CREATE TABLE IF NOT EXISTS api_kontingente (
  mandant_id TEXT NOT NULL,
  modul TEXT NOT NULL,
  monat_limit_aufrufe INTEGER,
  monat_limit_kosten_mikro_usd INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, modul)
);

-- Einzelne Anweisungen: D1 begrenzt die Länge von UNION-Ketten
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'rastplaetze', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'sonnen_ausrichtung', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'checklisten', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'wartung', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'verbrauch', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'optimierungen', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'vorschlaege', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'buchungsimport', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'ki_recherche', 1 FROM mandanten;
INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT id, 'google_dienste', 1 FROM mandanten;
