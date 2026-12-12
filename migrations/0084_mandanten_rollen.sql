-- Mandantenfähigkeit, Schritt 2: Rollen je Team (#402, Plan docs/plan-2.0.0.md §3.3).
--
-- Ab jetzt führt `mandant_mitglieder` Rolle und Mitreisenden je Team; der Code schreibt die
-- Mitgliedschaften selbst. Die Übergangs-Trigger aus 0083 entfallen – sie würden die Rolle sonst
-- bei jeder Änderung an `users` mit dem Altwert aus `users.role` überschreiben.
--
-- `users.role` und `users.mitreisender_id` bleiben als Spiegel für das Bestands-Team stehen
-- (Rücksprung auf 1.8.x bleibt möglich) und werden mit dem Aufräumen am Ende von #403 entfernt.
-- Das Betreiber-Merkmal `users.ist_betreiber` setzt Andreas von Hand (siehe Release-Notizen).

DROP TRIGGER IF EXISTS mandant_mitglieder_sync_insert;
DROP TRIGGER IF EXISTS mandant_mitglieder_sync_update;

-- Sicherheitsnetz: Benutzer ohne Mitgliedschaft (sollte es dank der Trigger nicht geben)
INSERT OR IGNORE INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id)
SELECT u.id, 'mandant_bestand',
       CASE u.role WHEN 'system_admin' THEN 'owner' WHEN 'admin' THEN 'admin' ELSE 'member' END,
       u.mitreisender_id
FROM users u
WHERE NOT EXISTS (SELECT 1 FROM mandant_mitglieder mm WHERE mm.user_id = u.id);
