-- Mandantenfähigkeit (#403, Modul Integrationen): Kalender-Token und iCal-Cache je Team.
--
-- Wichtig für den Betrieb: direkt vor dem Deploy anwenden. Bis der neue Code läuft, schlägt die
-- Anzeige/Erneuerung des Kalender-Tokens fehl (alter Code fragt `id = 1`); Abos laufen weiter.
--
-- `integration_calendar_token` hatte genau eine Zeile (`id INTEGER PRIMARY KEY CHECK (id = 1)`) für
-- die ganze App. Jedes Team braucht ein eigenes Kalender-Abo; der Upsert (ON CONFLICT) würde sonst
-- den Token des anderen Teams überschreiben. Der Primärschlüssel lässt sich nicht ändern, daher
-- Neuaufbau mit `mandant_id` als Primärschlüssel. Die bestehende Zeile behält ihr Team (seit 0083
-- 'mandant_bestand'), bestehende Abo-URLs bleiben gültig.
--
-- Keine Tabelle verweist auf diese, ein DROP löscht also nichts mit. Die Tabelle ist nicht im Backup.

CREATE TABLE integration_calendar_token_neu (
  mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand' PRIMARY KEY,
  token_id TEXT NOT NULL,
  token_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (token_id) REFERENCES integration_tokens(id)
);
INSERT INTO integration_calendar_token_neu (mandant_id, token_id, token_value, updated_at)
SELECT mandant_id, token_id, token_value, updated_at FROM integration_calendar_token;
DROP TABLE integration_calendar_token;
ALTER TABLE integration_calendar_token_neu RENAME TO integration_calendar_token;

-- `integration_ical_cache` (letzter guter Stand der Feeds) hatte `feed_key` als Primärschlüssel:
-- Die Teams würden sich den Cache gegenseitig überschreiben. Neuaufbau mit (mandant_id, feed_key);
-- reiner Cache, keine Verweise, nicht im Backup.
CREATE TABLE integration_ical_cache_neu (
  mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
  feed_key TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, feed_key)
);
INSERT INTO integration_ical_cache_neu (mandant_id, feed_key, body, updated_at)
SELECT mandant_id, feed_key, body, updated_at FROM integration_ical_cache;
DROP TABLE integration_ical_cache;
ALTER TABLE integration_ical_cache_neu RENAME TO integration_ical_cache;

-- Pack-Zustand für Integrationen: Der alte Code setzte `mandant_id` nicht (Default Bestand).
-- Jede Zeile bekommt das Team ihres Urlaubs.
UPDATE integration_vacation_state
SET mandant_id = (SELECT u.mandant_id FROM urlaube u WHERE u.id = integration_vacation_state.vacation_id)
WHERE EXISTS (
  SELECT 1 FROM urlaube u
  WHERE u.id = integration_vacation_state.vacation_id AND u.mandant_id <> integration_vacation_state.mandant_id
);
