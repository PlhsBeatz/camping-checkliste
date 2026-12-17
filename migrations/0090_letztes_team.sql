-- Mehrere Mitgliedschaften je Nutzer (#405): zuletzt genutztes Team merken.
--
-- Die Anmeldung öffnet dieses Team statt der ältesten Mitgliedschaft; der Teamwechsel
-- (/api/auth/team-wechseln) schreibt es. Ohne Fremdschlüssel (SQLite erlaubt ADD COLUMN … REFERENCES
-- nur mit Default NULL; ein gelöschtes Team fällt bei der Auswahl ohnehin heraus).
ALTER TABLE users ADD COLUMN letzter_mandant_id TEXT;
