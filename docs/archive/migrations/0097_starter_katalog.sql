-- Onboarding mit Starter-Ausrüstung (#256, Plan §12.1).
--
-- Der Katalog der Gegenstandsarten liegt als JSON im Repo (src/lib/katalog/starter-katalog.json) und wird beim
-- Import als Kopie ins Team übernommen. Die Kopie merkt sich den Katalogeintrag (`katalog_artikel_id`, bei Kategorien `katalog_id`) – Grundlage für
-- spätere Statistiken und das Stöbern (§12.2/§12.5), ohne Freitexte anderer Teams zu lesen. Ein Team ändert
-- und löscht seine Kopien frei.
--
-- mandanten.onboarding_erledigt_am: Onboarding angeboten und erledigt bzw. übersprungen. Bestehende Teams haben
-- ihre Ausrüstung schon – für sie gilt es als erledigt.
ALTER TABLE ausruestungsgegenstaende ADD COLUMN katalog_artikel_id TEXT;
ALTER TABLE kategorien ADD COLUMN katalog_id TEXT;
ALTER TABLE hauptkategorien ADD COLUMN katalog_id TEXT;
ALTER TABLE mandanten ADD COLUMN onboarding_erledigt_am TEXT;

UPDATE mandanten SET onboarding_erledigt_am = datetime('now');

CREATE INDEX IF NOT EXISTS idx_ausruestungsgegenstaende_katalog ON ausruestungsgegenstaende(mandant_id, katalog_artikel_id);
