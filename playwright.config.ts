import { defineConfig, devices } from '@playwright/test'

/**
 * Smoke-Tests mit eigener lokaler D1 (Wrangler-Umgebung `e2e`).
 * Vor dem Server-Start legt `e2e/prepare-db.mjs` die DB frisch an; das Setup-Projekt
 * erstellt den ersten Admin über /api/auth/bootstrap.
 *
 * Zwei Server-Varianten:
 * - `pnpm test:e2e` – gegen `next dev` mit Turbopack (lokal bequem, kompiliert Seiten aber erst
 *   beim Aufruf). `E2E_WEBPACK=1` startet `next dev` mit Webpack (Rückfall, braucht mehr Speicher).
 *   Lokal möglichst nur die betroffenen Specs laufen lassen; den Gesamtlauf übernimmt die CI.
 * - `pnpm test:e2e:build` bzw. `E2E_SERVER=build` – gegen den gebauten Worker
 *   (`opennextjs-cloudflare build`) in `wrangler dev`: so wie in Produktion, inkl. Durable Object
 *   für den Packlisten-Sync, und ohne Übersetzen während der Tests. So läuft die CI.
 * Einmalig vorher `pnpm exec playwright install chromium`.
 */
const PORT = Number(process.env.E2E_PORT ?? 3100)
const E2E_BASE_URL = `http://localhost:${PORT}`
const BUILT = process.env.E2E_SERVER === 'build'
// Fester Test-Schlüssel; überschreibt .dev.vars
const JWT_SECRET = 'e2e-test-secret-nur-fuer-lokale-tests-0123456789'

export default defineConfig({
  testDir: './e2e',
  // Tests teilen sich eine DB (eigene Daten je Test, gemeinsamer Admin)
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Dev-Server kompiliert Seiten beim ersten Aufruf – großzügige Timeouts
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: E2E_BASE_URL,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 900 },
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      dependencies: ['setup'],
      testIgnore: /query-pages\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
        storageState: 'e2e/.auth/admin.json',
      },
    },
    {
      // Seiten-Durchlauf kompiliert ~20 Routen on demand und braucht viel Speicher im
      // Dev-Server – zuletzt, damit ein Engpass die übrigen Smoke-Tests nicht mitreißt.
      name: 'seiten-durchlauf',
      dependencies: ['chromium'],
      testMatch: /query-pages\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
        storageState: 'e2e/.auth/admin.json',
      },
    },
  ],
  webServer: BUILT
    ? {
        // Gebauter Worker (vorher `opennextjs-cloudflare build`, siehe scripts/e2e-build.mjs)
        command: [
          'node e2e/prepare-db.mjs &&',
          'node node_modules/wrangler/bin/wrangler.js dev --env e2e',
          `--port ${PORT} --ip 127.0.0.1 --show-interactive-dev-session=false`,
          `--var JWT_SECRET:${JWT_SECRET}`,
        ].join(' '),
        url: `${E2E_BASE_URL}/api/health`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: { WRANGLER_SEND_METRICS: 'false' },
      }
    : {
        command: `node e2e/prepare-db.mjs && node scripts/next-dev.mjs --port ${PORT}${process.env.E2E_WEBPACK ? ' --webpack' : ''}`,
        url: `${E2E_BASE_URL}/api/health`,
        reuseExistingServer: false,
        timeout: 240_000,
        env: {
          // Wrangler-Umgebung „e2e“: eigene lokale D1, die Dev-DB bleibt unberührt
          NEXT_DEV_WRANGLER_ENV: 'e2e',
          JWT_SECRET,
          // Mehr Heap für `next dev`: vor allem mit Webpack startet der Server beim Kompilieren
          // vieler Routen sonst neu („approaching the used memory threshold“) und Anfragen laufen
          // in ECONNRESET/ERR_CONNECTION_REFUSED. Turbopack bleibt im Gesamtlauf darunter.
          NODE_OPTIONS: [process.env.NODE_OPTIONS, '--max-old-space-size=6144'].filter(Boolean).join(' '),
        },
      },
})
