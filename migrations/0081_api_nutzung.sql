-- Nutzung kostenpflichtiger externer APIs messen (#352): eine Zeile je
-- Mandant/Anbieter/Modul/Monat, hochgezählt per UPSERT je Aufruf.
-- `mandant_id` bleibt bis zur Mandantenfähigkeit (2.0.0) leer.
-- `modul`: bei OpenRouter die Funktion (z. B. buchungsanalyse), bei Google die SKU
-- (z. B. places_details). `kosten_mikro_usd`: Kosten in Millionstel US-Dollar laut
-- OpenRouter-Usage-Accounting; bei Google 0 (nur Aufrufe gezählt).
CREATE TABLE IF NOT EXISTS api_nutzung (
  mandant_id TEXT,
  anbieter TEXT NOT NULL,
  modul TEXT NOT NULL,
  monat TEXT NOT NULL,
  aufrufe INTEGER NOT NULL DEFAULT 0,
  tokens_ein INTEGER NOT NULL DEFAULT 0,
  tokens_aus INTEGER NOT NULL DEFAULT 0,
  kosten_mikro_usd INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- NULL ist in UNIQUE-Indizes nicht gleich NULL – daher über COALESCE
CREATE UNIQUE INDEX IF NOT EXISTS idx_api_nutzung_schluessel
  ON api_nutzung (COALESCE(mandant_id, ''), anbieter, modul, monat);

CREATE INDEX IF NOT EXISTS idx_api_nutzung_monat ON api_nutzung (monat DESC);
