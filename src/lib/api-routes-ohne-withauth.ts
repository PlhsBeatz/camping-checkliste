/**
 * API-Routen, die bewusst NICHT über `withAuth` laufen – mit Begründung (#346).
 *
 * Alle anderen `src/app/api/**\/route.ts` müssen jeden Handler als `export const X = withAuth(…)`
 * exportieren; der Wächter-Test `src/lib/__tests__/api-routes-withauth.test.ts` prüft das.
 * Neue Einträge nur mit triftigem Grund (keine Sitzung möglich, eigene Token-Prüfung,
 * Free-Tier-Proxy ohne D1). Pfade relativ zu `src/app/api`.
 *
 * Bewusst ohne Abhängigkeiten, damit der Test die Liste ohne D1/Auth laden kann;
 * `api-handler.ts` exportiert sie weiter.
 */
export const API_ROUTES_OHNE_WITHAUTH: Readonly<Record<string, string>> = {
  'auth/login/route.ts': 'Anmeldung – noch keine Sitzung',
  'auth/logout/route.ts': 'Abmeldung muss auch mit ungültiger Sitzung funktionieren',
  'auth/bootstrap/route.ts': 'Ersteinrichtung – noch kein Benutzer',
  'auth/accept-invite/route.ts':
    'Einladung über Token: neues Konto entsteht erst; bestehende Konten prüft die Route selbst (Session + Token-Version, #405)',
  'auth/me/route.ts':
    'Sitzungsprüfung selbst: eigenes 401-Format { user: null }, liest den vollen User-Datensatz in einem D1-Zugriff',
  'auth/change-password/route.ts':
    'Braucht Passwort-Hash und must_change_password – withAuth läse den User doppelt',
  'auth/passwort-link/anfordern/route.ts': 'Passwort vergessen (#535) – noch keine Sitzung, eigene Begrenzung je Adresse und IP',
  'auth/passwort-link/pruefen/route.ts': 'Link zum Zurücksetzen (#535): das Token ist der Nachweis',
  'auth/passwort-link/einloesen/route.ts': 'Neues Passwort über den Link (#535): das Token ist der Nachweis',
  'auth/team-wechseln/route.ts':
    'Teamwechsel (#405) muss auch aus einem gesperrten Team gehen – withAuth antwortet dort mit tenant_locked',
  'health/route.ts': 'Uptime-Check ohne Anmeldung, liefert keine Daten',
  'integrations/booking-import/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/calendar.ics/route.ts': 'Kalender-Token in der URL',
  'integrations/trip-status/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/trip-status/open-items/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/vacations/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/wartung-status/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/cron/daily/route.ts': 'Cron-Aufruf mit INTEGRATION_CRON_SECRET',
  'map-tiles/[source]/[z]/[x]/[y]/route.ts':
    'Kachel-Proxy: nur JWT-Prüfung der Middleware, ohne D1 (Free-Tier)',
  'pitch-orientation/route.ts': 'Overpass-Proxy: requireSession ohne D1 (Free-Tier)',
}
