-- Betriebsübersicht (#410): letzte Aktivität und Speicher je Team.
--
-- `zuletzt_aktiv`: Kalendertag (UTC, YYYY-MM-DD) der letzten API-Anfrage eines Mitglieds; `requireAuth`
-- schreibt höchstens einmal am Tag je Team (Free Tier: keine Schreiblast pro Anfrage).
-- `speicher_*`: zuletzt ermittelte Dateien/Bytes unter `m/<team>/` in R2 – ermittelt auf Knopfdruck im
-- Betriebsbereich, nicht bei jedem Aufruf der Übersicht (R2-Listen kosten Zeit).
ALTER TABLE mandanten ADD COLUMN zuletzt_aktiv TEXT;
ALTER TABLE mandanten ADD COLUMN speicher_bytes INTEGER;
ALTER TABLE mandanten ADD COLUMN speicher_dateien INTEGER;
ALTER TABLE mandanten ADD COLUMN speicher_stand TEXT;
