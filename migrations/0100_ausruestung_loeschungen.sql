-- Zwischenablage für „Rückgängig“ nach dem Löschen mehrerer Gegenstände.
--
-- Beim Löschen sichert der Worker die Zeilen des Gegenstands und alles, was mit ihm verschwindet
-- (Tags, Links, Packlisten-Einträge samt Packstand …) rein in SQL hierher: je Tabelle und Gegenstand
-- eine Zeile mit einem JSON-Array. Bewusst ohne Fremdschlüssel – der Gegenstand existiert ja nicht mehr.
-- Einträge älter als 7 Tage räumt die nächste Mehrfachlöschung des Teams ab.
CREATE TABLE ausruestung_loeschungen (
  mandant_id TEXT NOT NULL,
  loeschung_id TEXT NOT NULL,
  tabelle TEXT NOT NULL,
  gegenstand_id TEXT NOT NULL,
  zeilen_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, loeschung_id, tabelle, gegenstand_id)
);
