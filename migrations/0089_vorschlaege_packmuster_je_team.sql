-- Mandantenfähigkeit (#403, Modul Smart-Vorschläge/Packmuster): Schlüssel je Team.
--
-- `smart_vorschlaege`: Der eindeutige Index (kind, fingerprint) würde verhindern, dass zwei Teams
-- denselben Vorschlag haben (z. B. „xor:<id>|<id>“), und der Abgleich im Code fände den Vorschlag
-- des anderen Teams. Index-basiert, daher nur Index tauschen.
DROP INDEX IF EXISTS idx_smart_vorschlaege_fingerprint;
CREATE UNIQUE INDEX IF NOT EXISTS idx_smart_vorschlaege_fingerprint
    ON smart_vorschlaege (mandant_id, kind, fingerprint);

-- `packing_pattern_snapshot`: eine Zeile 'current' für die ganze App (Primärschlüssel id). Jedes Team
-- bekommt seine eigenen Packmuster. Primärschlüssel lässt sich nicht ändern → Neuaufbau mit
-- PRIMARY KEY (mandant_id, id). `id` bleibt, damit ein 1.x-Backup (ohne mandant_id, Default Bestand)
-- weiter einspielbar ist. Keine Verweise auf die Tabelle; der Inhalt wird täglich neu berechnet.
CREATE TABLE packing_pattern_snapshot_neu (
    mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    computed_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (mandant_id, id)
);
INSERT INTO packing_pattern_snapshot_neu (mandant_id, id, payload_json, computed_at)
SELECT mandant_id, id, payload_json, computed_at FROM packing_pattern_snapshot;
DROP TABLE packing_pattern_snapshot;
ALTER TABLE packing_pattern_snapshot_neu RENAME TO packing_pattern_snapshot;
