/**
 * Wo `getDB()` direkt aufgerufen werden darf (#404, Plan §5.2).
 *
 * Alle übrigen Stellen bekommen die Datenbank aus `withAuth` (`({ db, tenant }) => …`) und damit
 * immer zusammen mit dem Team der Anfrage. Wer `getDB()` selbst holt, muss das Team selbst
 * ermitteln – das soll nur an wenigen, begründeten Stellen passieren.
 *
 * Genutzt von `eslint.config.mjs` (Regel) und `src/lib/__tests__/getdb-freigaben.test.ts`
 * (Routen hier müssen auch in `API_ROUTES_OHNE_WITHAUTH` stehen). Pfade relativ zum Repo.
 */
export const GETDB_FREIGABEN = {
  'src/lib/db/client.ts': 'Definition',
  'src/lib/api-handler.ts': 'withAuth reicht db und tenant an die Handler',
  'src/lib/api-auth.ts': 'requireAuth lädt Benutzer und Mitgliedschaft',
  'src/lib/integration-auth.ts': 'Integrations-Token: Team kommt aus dem Token',
  'src/lib/integration-events.ts': 'notifyIntegrationChange aus Durable Object/Routen mit Team-Parameter',
  'src/lib/db/api-nutzung.ts': 'trackApiNutzung im Hintergrund (waitUntil), Team steht im Eintrag',
  'src/lib/fremd-api-zugang.ts': 'Modul-/Kontingentprüfung vor Fremd-API-Aufrufen, Team kommt als Parameter (#255)',
  // Routen ohne withAuth (Begründung in src/lib/api-routes-ohne-withauth.ts)
  'src/app/api/auth/accept-invite/route.ts': 'ohne withAuth',
  'src/app/api/auth/bootstrap/route.ts': 'ohne withAuth',
  'src/app/api/auth/change-password/route.ts': 'ohne withAuth',
  'src/app/api/auth/login/route.ts': 'ohne withAuth',
  'src/app/api/auth/me/route.ts': 'ohne withAuth',
  'src/app/api/auth/passwort-link/anfordern/route.ts': 'ohne withAuth',
  'src/app/api/auth/passwort-link/pruefen/route.ts': 'ohne withAuth',
  'src/app/api/auth/passwort-link/einloesen/route.ts': 'ohne withAuth',
  'src/app/api/auth/team-wechseln/route.ts': 'ohne withAuth',
  'src/app/api/health/route.ts': 'ohne withAuth',
  'src/app/api/integrations/booking-import/route.ts': 'ohne withAuth',
  'src/app/api/integrations/calendar.ics/route.ts': 'ohne withAuth',
  'src/app/api/integrations/cron/daily/route.ts': 'ohne withAuth (Cron)',
  'src/app/api/integrations/trip-status/open-items/route.ts': 'ohne withAuth',
  'src/app/api/integrations/trip-status/route.ts': 'ohne withAuth',
  'src/app/api/integrations/vacations/route.ts': 'ohne withAuth',
  'src/app/api/integrations/wartung-status/route.ts': 'ohne withAuth',
}
