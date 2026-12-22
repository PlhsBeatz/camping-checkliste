-- Mandantenfähigkeit, Schritt 1: Datenmodell (#401, Plan docs/plan-2.0.0.md §5.1).
--
-- Vorgehen A (entschieden 12.12.2026): abwärtskompatibel zum laufenden Code.
-- * Neue Tabellen `mandanten` (Anzeige: „Team“) und `mandant_mitglieder`.
-- * Bestandsdaten gehören dem Team 'mandant_bestand' („Mein Team“, umbenennbar im Betriebsbereich).
-- * `mandant_id` an allen fachlichen Tabellen mit DEFAULT 'mandant_bestand': Der heutige Code schreibt weiter
--   ohne die Spalte, jede Zeile landet im Bestands-Team. Eindeutige Schlüssel je Team und das
--   Entfernen der Defaults folgen je Fachmodul mit der Datenschicht (#403) – vorher kein zweites Team.
-- * Ohne REFERENCES auf `mandanten`: SQLite erlaubt ADD COLUMN mit Fremdschlüssel nur mit Default NULL.
-- * Mitgliedschaften entstehen aus `users` (role → rolle, mitreisender_id). Bis #402 die Rollen umstellt,
--   halten Trigger sie mit `users` deckungsgleich; #402 entfernt die Trigger.
-- * Global bzw. je Benutzer, ohne `mandant_id`: users, push_subscriptions, login_attempts,
--   feedback_submissions, wohnwagen_katalog, ai_call_cache, campingplatz_routen_cache,
--   campingplatz_segment_routen_cache. `api_nutzung` hat die Spalte bereits (#352).

CREATE TABLE IF NOT EXISTS mandanten (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  zeitzone TEXT NOT NULL DEFAULT 'Europe/Berlin',
  waehrung TEXT NOT NULL DEFAULT 'EUR',
  sprache TEXT NOT NULL DEFAULT 'de',
  lizenz TEXT,
  lizenz_bis TEXT,
  status TEXT NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'gesperrt', 'loeschung_angefordert')),
  erstellt_am TEXT NOT NULL DEFAULT (datetime('now')),
  geloescht_am TEXT
);

CREATE TABLE IF NOT EXISTS mandant_mitglieder (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mandant_id TEXT NOT NULL REFERENCES mandanten(id) ON DELETE CASCADE,
  rolle TEXT NOT NULL CHECK (rolle IN ('guest', 'member', 'admin', 'owner')),
  mitreisender_id TEXT REFERENCES mitreisende(id) ON DELETE SET NULL,
  erstellt_am TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, mandant_id)
);
CREATE INDEX IF NOT EXISTS idx_mandant_mitglieder_mandant ON mandant_mitglieder (mandant_id);
-- Ein Mitreisender ist je Team höchstens mit einem Benutzer verknüpft
CREATE UNIQUE INDEX IF NOT EXISTS idx_mandant_mitglieder_mitreisender
  ON mandant_mitglieder (mandant_id, mitreisender_id) WHERE mitreisender_id IS NOT NULL;

-- Benutzer: Merkmale über den Teams (Plan §5.1); `role` und `mitreisender_id` entfallen mit #402/#403
ALTER TABLE users ADD COLUMN ist_betreiber INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN email_verifiziert_am TEXT;
ALTER TABLE users ADD COLUMN sprache TEXT;
ALTER TABLE users ADD COLUMN geloescht_am TEXT;

-- Bestands-Team und Mitgliedschaften
INSERT OR IGNORE INTO mandanten (id, name) VALUES ('mandant_bestand', 'Mein Team');

INSERT OR IGNORE INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id)
SELECT id, 'mandant_bestand',
       CASE role WHEN 'system_admin' THEN 'owner' WHEN 'admin' THEN 'admin' ELSE 'member' END,
       mitreisender_id
FROM users;

-- Übergang bis #402: Mitgliedschaften folgen Änderungen an users (Anlegen, Rolle, Mitreisender).
-- Löschen erledigt ON DELETE CASCADE.
CREATE TRIGGER IF NOT EXISTS mandant_mitglieder_sync_insert AFTER INSERT ON users
BEGIN
  INSERT OR IGNORE INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id)
  VALUES (NEW.id, 'mandant_bestand', CASE NEW.role WHEN 'system_admin' THEN 'owner' WHEN 'admin' THEN 'admin' ELSE 'member' END, NEW.mitreisender_id);
END;

CREATE TRIGGER IF NOT EXISTS mandant_mitglieder_sync_update AFTER UPDATE OF role, mitreisender_id ON users
BEGIN
  UPDATE mandant_mitglieder
  SET rolle = CASE NEW.role WHEN 'system_admin' THEN 'owner' WHEN 'admin' THEN 'admin' ELSE 'member' END, mitreisender_id = NEW.mitreisender_id
  WHERE user_id = NEW.id AND mandant_id = 'mandant_bestand';
END;

-- Nutzungsmessung (#352) dem Bestands-Team zuordnen; neue Zeilen setzt die Datenschicht (#403)
UPDATE api_nutzung SET mandant_id = 'mandant_bestand' WHERE mandant_id IS NULL;

-- Eigene Daten des Teams: mandant_id + Index

ALTER TABLE urlaube ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_urlaube_mandant ON urlaube (mandant_id);
ALTER TABLE mitreisende ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_mitreisende_mandant ON mitreisende (mandant_id);
ALTER TABLE mitreisenden_gruppe ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_mitreisenden_gruppe_mandant ON mitreisenden_gruppe (mandant_id);
ALTER TABLE transportmittel ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_transportmittel_mandant ON transportmittel (mandant_id);
ALTER TABLE hauptkategorien ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_hauptkategorien_mandant ON hauptkategorien (mandant_id);
ALTER TABLE kategorien ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_kategorien_mandant ON kategorien (mandant_id);
ALTER TABLE tags ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_tags_mandant ON tags (mandant_id);
ALTER TABLE tag_kategorien ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_tag_kategorien_mandant ON tag_kategorien (mandant_id);
ALTER TABLE ausruestungsgegenstaende ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_ausruestungsgegenstaende_mandant ON ausruestungsgegenstaende (mandant_id);
ALTER TABLE ausruestung_alternativgruppen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_ausruestung_alternativgruppen_mandant ON ausruestung_alternativgruppen (mandant_id);
ALTER TABLE ausruestung_importe ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_ausruestung_importe_mandant ON ausruestung_importe (mandant_id);
ALTER TABLE packlisten_vorlagen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_packlisten_vorlagen_mandant ON packlisten_vorlagen (mandant_id);
ALTER TABLE campingplaetze ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_campingplaetze_mandant ON campingplaetze (mandant_id);
ALTER TABLE rastplaetze ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_rastplaetze_mandant ON rastplaetze (mandant_id);
ALTER TABLE checklisten ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_checklisten_mandant ON checklisten (mandant_id);
ALTER TABLE faelligkeiten ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_faelligkeiten_mandant ON faelligkeiten (mandant_id);
ALTER TABLE faelligkeit_vorlagen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_faelligkeit_vorlagen_mandant ON faelligkeit_vorlagen (mandant_id);
ALTER TABLE optimierungen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_optimierungen_mandant ON optimierungen (mandant_id);
ALTER TABLE verbrauch_medien ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_verbrauch_medien_mandant ON verbrauch_medien (mandant_id);
ALTER TABLE verbrauch_messungen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_verbrauch_messungen_mandant ON verbrauch_messungen (mandant_id);
ALTER TABLE smart_vorschlaege ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_smart_vorschlaege_mandant ON smart_vorschlaege (mandant_id);
ALTER TABLE booking_import_pending ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_booking_import_pending_mandant ON booking_import_pending (mandant_id);
ALTER TABLE einladungen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_einladungen_mandant ON einladungen (mandant_id);
ALTER TABLE integration_tokens ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_integration_tokens_mandant ON integration_tokens (mandant_id);
ALTER TABLE integration_webhooks ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_integration_webhooks_mandant ON integration_webhooks (mandant_id);
ALTER TABLE app_einstellungen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_app_einstellungen_mandant ON app_einstellungen (mandant_id);
ALTER TABLE attention_snooze ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_attention_snooze_mandant ON attention_snooze (mandant_id);
ALTER TABLE packing_pattern_snapshot ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
CREATE INDEX IF NOT EXISTS idx_packing_pattern_snapshot_mandant ON packing_pattern_snapshot (mandant_id);

-- Kindtabellen: mandant_id für direkte Filter und Löschen je Team; Indizes folgen mit den Abfragen (#403)
ALTER TABLE ausruestung_alternativgruppe_items ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE ausruestungsgegenstaende_links ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE ausruestungsgegenstaende_standard_mitreisende ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE ausruestungsgegenstaende_tags ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE campingplatz_fotos ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE checklisten_eintraege ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE checklisten_kategorien ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE faelligkeiten_historie ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE integration_calendar_token ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE integration_ical_cache ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE integration_vacation_state ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE integration_webhook_deliveries ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE mitreisende_berechtigungen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE optimierungen_fotos ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE optimierungen_links ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE packliste_xor_ignoriert ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE packlisten ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE packlisten_eintraege ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE packlisten_eintraege_temporaer ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE packlisten_eintrag_gruppen ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE packlisten_eintrag_gruppen_temporaer ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE packlisten_eintrag_mitreisende ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE packlisten_eintrag_mitreisende_temporaer ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE transportmittel_festgewicht_manuell ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE urlaub_campingplaetze ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE urlaub_campingplatz_emails ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE urlaub_mitreisende ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE urlaub_transportmittel ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE verbrauch_ereignisse ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE verbrauch_medien_ausruestung ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
ALTER TABLE vorlagen_eintraege ADD COLUMN mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand';
