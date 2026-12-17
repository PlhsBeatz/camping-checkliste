-- Tageslauf je Team (#408): welches Team ist für welchen Kalendertag (in seiner Zeitzone) erledigt.
--
-- Der Cron läuft stündlich und arbeitet je Aufruf nur wenige Teams ab, deren Ortszeit 05:00 erreicht
-- hat und deren `datum` noch nicht dem heutigen Tag entspricht. So bleibt jeder Aufruf klein (Free Tier)
-- und jedes Team bekommt seine Erinnerungen am eigenen Kalendertag.
CREATE TABLE IF NOT EXISTS tageslauf_stand (
  mandant_id TEXT PRIMARY KEY REFERENCES mandanten(id) ON DELETE CASCADE,
  datum TEXT NOT NULL,
  aktualisiert_am TEXT NOT NULL DEFAULT (datetime('now'))
);
