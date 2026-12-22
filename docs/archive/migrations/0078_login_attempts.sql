-- Fehlgeschlagene Login-Versuche für Rate-Limit / temporäre Sperre (src/lib/login-rate-limit.ts)
-- key: 'email:<normalisierte E-Mail>' oder 'ip:<SHA-256 der IP>' (IP nicht im Klartext)
-- Zeiten als Unix-Sekunden
CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);
