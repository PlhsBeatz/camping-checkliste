-- Mandantenfähigkeit (#403, Modul Ausrüstung/Kategorien/Tags): Titel je Team eindeutig.
--
-- `hauptkategorien.titel` und `packlisten_vorlagen.titel` hatten ein fest eingebautes UNIQUE – zwei
-- Teams könnten dann nicht beide eine Hauptkategorie „Küche“ anlegen. Ein eingebautes UNIQUE lässt
-- sich nicht löschen, daher Neuaufbau mit UNIQUE (mandant_id, titel).
--
-- D1 führt Migrationen in einer Transaktion mit aktiven Fremdschlüsseln aus; `PRAGMA foreign_keys=OFF`
-- wirkt dort nicht.
--
-- hauptkategorien: `kategorien.hauptkategorie_id` verweist mit ON DELETE RESTRICT – ein DROP scheitert,
-- solange Kategorien darauf zeigen (auch mit defer_foreign_keys). Die Verweise werden deshalb gesichert,
-- vorübergehend auf einen Platzhalter gesetzt (bis zum COMMIT aufgeschobene Verletzung) und nach dem
-- Neuaufbau zurückgespielt. Fehlt danach ein Verweis, scheitert das COMMIT – es geht nichts verloren.
-- Der Zeitstempel-Trigger der Kategorien wird dafür kurz entfernt, damit `updated_at` erhalten bleibt.
--
-- packlisten_vorlagen: `vorlagen_eintraege` hängt per ON DELETE CASCADE daran (wie in 0085) – die
-- Einträge werden gesichert und nach dem Neuaufbau zurückgespielt.
--
-- Der Default 'mandant_bestand' bleibt vorerst (Backup-Import alter Sicherungen, siehe 0085).

PRAGMA defer_foreign_keys = true;

-- ── hauptkategorien ─────────────────────────────────────────────────────────

DROP TRIGGER IF EXISTS update_kategorien_timestamp;

CREATE TABLE kategorien_hk_sicherung AS SELECT id, hauptkategorie_id FROM kategorien;
-- Platzhalter je Zeile: UNIQUE (hauptkategorie_id, titel) erlaubt keinen gemeinsamen Platzhalter
UPDATE kategorien SET hauptkategorie_id = '__umbau__' || id;

CREATE TABLE hauptkategorien_sicherung AS
SELECT id, titel, reihenfolge, created_at, updated_at,
       pauschalgewicht, pauschal_pro_person, pauschal_transport_id, mandant_id
FROM hauptkategorien;

DROP TABLE hauptkategorien;

CREATE TABLE hauptkategorien (
    id TEXT PRIMARY KEY,
    titel TEXT NOT NULL,
    reihenfolge INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    pauschalgewicht REAL,
    pauschal_pro_person INTEGER DEFAULT 0,
    pauschal_transport_id TEXT REFERENCES transportmittel(id) ON DELETE SET NULL,
    mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    UNIQUE (mandant_id, titel)
);

INSERT INTO hauptkategorien (
    id, titel, reihenfolge, created_at, updated_at,
    pauschalgewicht, pauschal_pro_person, pauschal_transport_id, mandant_id
)
SELECT id, titel, reihenfolge, created_at, updated_at,
       pauschalgewicht, pauschal_pro_person, pauschal_transport_id, mandant_id
FROM hauptkategorien_sicherung;
DROP TABLE hauptkategorien_sicherung;

UPDATE kategorien
SET hauptkategorie_id = (SELECT s.hauptkategorie_id FROM kategorien_hk_sicherung s WHERE s.id = kategorien.id);
DROP TABLE kategorien_hk_sicherung;

CREATE INDEX IF NOT EXISTS idx_hauptkategorien_mandant ON hauptkategorien (mandant_id);

CREATE TRIGGER IF NOT EXISTS update_hauptkategorien_timestamp
AFTER UPDATE ON hauptkategorien
BEGIN
  UPDATE hauptkategorien SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_kategorien_timestamp
AFTER UPDATE ON kategorien
BEGIN
  UPDATE kategorien SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- ── packlisten_vorlagen ─────────────────────────────────────────────────────

CREATE TABLE vorlagen_eintraege_sicherung AS
SELECT vorlage_id, gegenstand_id, anzahl, created_at, mandant_id FROM vorlagen_eintraege;

CREATE TABLE packlisten_vorlagen_neu (
    id TEXT PRIMARY KEY,
    titel TEXT NOT NULL,
    beschreibung TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    UNIQUE (mandant_id, titel)
);

INSERT INTO packlisten_vorlagen_neu (id, titel, beschreibung, created_at, updated_at, mandant_id)
SELECT id, titel, beschreibung, created_at, updated_at, mandant_id FROM packlisten_vorlagen;

DROP TABLE packlisten_vorlagen;
ALTER TABLE packlisten_vorlagen_neu RENAME TO packlisten_vorlagen;

-- Einträge zurück (die CASCADE beim DROP hat sie gelöscht)
DELETE FROM vorlagen_eintraege;
INSERT INTO vorlagen_eintraege (vorlage_id, gegenstand_id, anzahl, created_at, mandant_id)
SELECT vorlage_id, gegenstand_id, anzahl, created_at, mandant_id FROM vorlagen_eintraege_sicherung;
DROP TABLE vorlagen_eintraege_sicherung;

CREATE INDEX IF NOT EXISTS idx_packlisten_vorlagen_mandant ON packlisten_vorlagen (mandant_id);

CREATE TRIGGER IF NOT EXISTS update_packlisten_vorlagen_timestamp
AFTER UPDATE ON packlisten_vorlagen
BEGIN
  UPDATE packlisten_vorlagen SET updated_at = datetime('now') WHERE id = NEW.id;
END;
