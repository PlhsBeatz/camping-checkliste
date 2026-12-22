-- Sitzungs-Widerruf: Jedes JWT trägt die token_version des Users (Claim "tv").
-- Hochzählen (Passwort ändern/zurücksetzen, „Auf allen Geräten abmelden“) macht alle
-- bestehenden Tokens ungültig. Siehe src/lib/auth.ts und src/lib/db-token-version.ts.
ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
