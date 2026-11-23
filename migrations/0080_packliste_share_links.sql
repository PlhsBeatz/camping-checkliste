-- Nur-Lese-Links zum Teilen einer Packliste (#257).
-- Token wird nur gehasht gespeichert (wie integration_tokens), widerrufbar über revoked_at.
CREATE TABLE IF NOT EXISTS packliste_share_links (
  id TEXT PRIMARY KEY,
  urlaub_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  name TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  revoked_at TEXT,
  FOREIGN KEY (urlaub_id) REFERENCES urlaube(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_packliste_share_links_urlaub ON packliste_share_links(urlaub_id);
