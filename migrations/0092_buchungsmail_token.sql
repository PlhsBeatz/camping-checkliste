-- Buchungsimport-Adresse je Team (#409, Plan §6.3): `buchung+<token>@<domain>`.
--
-- Das Token wird beim ersten Öffnen der Integrations-Einstellungen erzeugt (nicht hier – SQLite kennt
-- keinen sicheren Zufall). Mails ohne Token an die alte Adresse ordnet der Empfang weiterhin über den
-- Absender zu, bestehende Weiterleitungen funktionieren also ohne Neueinrichtung.
ALTER TABLE mandanten ADD COLUMN buchungsmail_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_mandanten_buchungsmail_token
  ON mandanten (buchungsmail_token) WHERE buchungsmail_token IS NOT NULL;
