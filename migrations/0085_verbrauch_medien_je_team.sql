-- Mandantenfähigkeit (#403, Modul Verbrauch): Medien-Schlüssel je Team eindeutig.
--
-- `verbrauch_medien.schluessel` hatte ein fest eingebautes UNIQUE – zwei Teams könnten dann nicht
-- beide „gas“ aktivieren. Ein eingebautes UNIQUE lässt sich nicht löschen, daher Neuaufbau mit
-- UNIQUE (mandant_id, schluessel).
--
-- Achtung CASCADE: D1 führt Migrationen in einer Transaktion aus, `PRAGMA foreign_keys=OFF` wirkt
-- dort nicht. `DROP TABLE verbrauch_medien` löscht deshalb per ON DELETE CASCADE alle Zeilen in
-- `verbrauch_medien_ausruestung`. Die Zuordnungen werden vorher gesichert und danach zurückgespielt.
--
-- Der Default 'mandant_bestand' bleibt vorerst: Der Backup-Import schreibt nur die Spalten aus dem
-- Backup, ein 1.x-Backup kennt `mandant_id` nicht. Er fällt mit den übrigen Defaults am Ende von #403.

PRAGMA defer_foreign_keys = true;

CREATE TABLE verbrauch_medien_ausruestung_sicherung AS
SELECT medium_id, equipment_id, created_at, mandant_id FROM verbrauch_medien_ausruestung;

CREATE TABLE verbrauch_medien_neu (
    id TEXT PRIMARY KEY,
    mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    schluessel TEXT NOT NULL,
    name TEXT NOT NULL,
    einheit TEXT NOT NULL DEFAULT 'kg',
    messmodus TEXT NOT NULL DEFAULT 'abnahme'
        CHECK (messmodus IN ('abnahme', 'zunahme')),
    label_wert_start TEXT NOT NULL DEFAULT 'Anfang',
    label_wert_ende TEXT NOT NULL DEFAULT 'Ende',
    ist_aktiv INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    dichte_kg_pro_l REAL,
    leergewicht_kg REAL,
    UNIQUE (mandant_id, schluessel)
);

INSERT INTO verbrauch_medien_neu (
    id, mandant_id, schluessel, name, einheit, messmodus,
    label_wert_start, label_wert_ende, ist_aktiv, sort_order,
    created_at, updated_at, dichte_kg_pro_l, leergewicht_kg
)
SELECT
    id, mandant_id, schluessel, name, einheit, messmodus,
    label_wert_start, label_wert_ende, ist_aktiv, sort_order,
    created_at, updated_at, dichte_kg_pro_l, leergewicht_kg
FROM verbrauch_medien;

DROP TABLE verbrauch_medien;
ALTER TABLE verbrauch_medien_neu RENAME TO verbrauch_medien;

-- Zuordnungen zurück (die CASCADE beim DROP hat sie gelöscht)
DELETE FROM verbrauch_medien_ausruestung;
INSERT INTO verbrauch_medien_ausruestung (medium_id, equipment_id, created_at, mandant_id)
SELECT medium_id, equipment_id, created_at, mandant_id FROM verbrauch_medien_ausruestung_sicherung;
DROP TABLE verbrauch_medien_ausruestung_sicherung;

-- Indizes und Trigger (beim DROP mit entfernt)
CREATE INDEX IF NOT EXISTS idx_verbrauch_medien_aktiv_sort
    ON verbrauch_medien (mandant_id, ist_aktiv, sort_order, name);

CREATE TRIGGER IF NOT EXISTS update_verbrauch_medien_timestamp
AFTER UPDATE ON verbrauch_medien
BEGIN
  UPDATE verbrauch_medien SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- Messungen: Abfragen je Team und Medium
CREATE INDEX IF NOT EXISTS idx_verbrauch_messungen_mandant_typ
    ON verbrauch_messungen (mandant_id, typ, messdatum_ende);
