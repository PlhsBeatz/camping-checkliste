-- Betriebsbereich Teil 2 (#410): Inhaber einladen und Teams mit Frist löschen.
--
-- `einladungen.role` hält wegen des alten CHECK nur 'admin'/'standard'; eine Einladung als Inhaber
-- trägt deshalb `als_inhaber = 1` (gespeicherte Rolle 'admin'), die Annahme vergibt dann 'owner'.
-- `mandanten.loeschen_ab`: Datum (YYYY-MM-DD), ab dem der tägliche Plattform-Lauf ein zur Löschung
-- vorgemerktes Team endgültig entfernt (Daten und Dateien).
ALTER TABLE einladungen ADD COLUMN als_inhaber INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mandanten ADD COLUMN loeschen_ab TEXT;
