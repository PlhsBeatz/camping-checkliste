-- Fahrzeugnamen je Team statt teamübergreifend eindeutig.
--
-- `transportmittel.name` ist seit 0001 global UNIQUE. Ein Neuaufbau der Tabelle scheidet aus: Beim DROP
-- setzt D1 die `transport_id`-Verweise (Ausrüstung, Packlisten, Urlaube …) auf NULL bzw. löscht sie.
-- Deshalb trägt künftig `anzeigename` den sichtbaren Namen, `name` ist nur noch ein eindeutiger
-- technischer Wert (bei neuen Fahrzeugen die ID).
--
-- Bestand bleibt bewusst NULL: Lesend gilt COALESCE(anzeigename, name). So stimmt der Name auch, wenn
-- der bisherige Code zwischen Migration und Deploy noch ein Fahrzeug anlegt oder umbenennt.
ALTER TABLE transportmittel ADD COLUMN anzeigename TEXT;

-- Im Team bleibt der Name eindeutig. Für den Bestand ist das immer erfüllt (bisher global eindeutig).
CREATE UNIQUE INDEX idx_transportmittel_name_je_team
  ON transportmittel (mandant_id, COALESCE(anzeigename, name));
