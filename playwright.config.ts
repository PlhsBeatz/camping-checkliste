import { defineConfig, devices } from '@playwright/test'

/**
 * Smoke-Tests gegen `pnpm dev` mit eigener lokaler D1 (Wrangler-Umgebung `e2e`).
 * Vor dem Server-Start legt `e2e/prepare-db.mjs` die DB frisch an; das Setup-Projekt
 * erstellt den ersten Admin über /api/auth/bootstrap.
 * Lokal: `pnpm test:e2e` (einmalig vorher `pnpm exec playwright install chromium`).
 */
const PORT = Number(process.env.E2E_PORT ?? 3100)
const E2E_BASE_URL = `http://localhost:${PORT}`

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
  webServer: {
    command: `node e2e/prepare-db.mjs && node scripts/next-dev.mjs --port ${PORT}`,
    url: `${E2E_BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      // Wrangler-Umgebung „e2e“: eigene lokale D1, die Dev-DB bleibt unberührt
      NEXT_DEV_WRANGLER_ENV: 'e2e',
      // Fester Test-Schlüssel; überschreibt .dev.vars (Shell-Werte haben Vorrang)
      JWT_SECRET: 'e2e-test-secret-nur-fuer-lokale-tests-0123456789',
      // Mehr Heap für `next dev`: sonst startet der Server auf dem CI-Runner beim
      // Kompilieren vieler Routen neu („approaching the used memory threshold“)
      // und Anfragen laufen in ERR_CONNECTION_REFUSED.
      NODE_OPTIONS: [process.env.NODE_OPTIONS, '--max-old-space-size=6144'].filter(Boolean).join(' '),
    },
  },
})
