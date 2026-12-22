-- Mandantenfähigkeit (#403, Modul Startseite/Einstellungen): Schlüssel je Team eindeutig.
--
-- `app_einstellungen.schluessel` und `attention_snooze.item_key` waren alleiniger Primärschlüssel –
-- zwei Teams könnten dann nicht beide dieselbe Einstellung speichern bzw. denselben Hinweis
-- zurückstellen, und die Upserts (ON CONFLICT) würden die Zeile des anderen Teams überschreiben.
-- Ein Primärschlüssel lässt sich nicht ändern, daher Neuaufbau mit PRIMARY KEY (mandant_id, …).
--
-- Keine Tabelle verweist per Fremdschlüssel auf diese beiden, ein DROP löscht also nichts mit.
-- Der Default 'mandant_bestand' bleibt (Plan §5.1 Punkt 4): ein 1.x-Backup kennt `mandant_id` nicht.

CREATE TABLE app_einstellungen_neu (
  mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
  schluessel TEXT NOT NULL,
  wert TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, schluessel)
);
INSERT INTO app_einstellungen_neu (mandant_id, schluessel, wert, updated_at)
SELECT mandant_id, schluessel, wert, updated_at FROM app_einstellungen;
DROP TABLE app_einstellungen;
ALTER TABLE app_einstellungen_neu RENAME TO app_einstellungen;

CREATE TABLE attention_snooze_neu (
  mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
  item_key TEXT NOT NULL,
  snoozed_until TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, item_key)
);
INSERT INTO attention_snooze_neu (mandant_id, item_key, snoozed_until, created_at)
SELECT mandant_id, item_key, snoozed_until, created_at FROM attention_snooze;
DROP TABLE attention_snooze;
ALTER TABLE attention_snooze_neu RENAME TO attention_snooze;

-- Die alten Indizes auf mandant_id (0083) fielen mit der Tabelle; der Primärschlüssel deckt
-- die Abfragen „alle Einträge eines Teams“ jetzt mit ab.
