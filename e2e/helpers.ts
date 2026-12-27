import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, type APIRequestContext, type Page } from '@playwright/test'

/** Fehler, nach denen der Dev-Server gerade neu startet (Speichergrenze von `next dev`). */
const RESTART_ERROR = /ERR_CONNECTION_(RESET|REFUSED|CLOSED)|ERR_EMPTY_RESPONSE|ECONNRESET|ECONNREFUSED|Target page.*closed/

/** Warten, bis der Dev-Server wieder antwortet (nach einem Neustart wegen Speichergrenze). */
async function waitForServer(page: Page, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await page.request.get('/api/health', { timeout: 10_000 })
      if (res.ok()) return
    } catch {
      // Server noch nicht da
    }
    await page.waitForTimeout(2_000)
  }
  throw new Error('Dev-Server nach Neustart nicht wieder erreichbar')
}

async function gotoAndHydrate(page: Page, url: string): Promise<void> {
  await page.goto(url)
  await page.waitForFunction(
    () => {
      const el = document.querySelector('main button, form button, button')
      return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber') || k.startsWith('__reactProps'))
    },
    undefined,
    { timeout: 90_000 }
  )
  await page.waitForLoadState('networkidle')
}

/**
 * Seite öffnen und warten, bis React hydratisiert hat. Im Dev-Server kommt die Hydration spät –
 * ohne Warten verpuffen Klicks bzw. Formulare werden nativ abgeschickt.
 *
 * `next dev` startet sich in CI bei Erreichen der Speichergrenze selbst neu („approaching the
 * used memory threshold, restarting…“). Bricht die Verbindung deshalb ab, wird nach dem
 * Neustart ein weiteres Mal geladen statt den Test scheitern zu lassen.
 */
export async function gotoHydrated(page: Page, url: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await gotoAndHydrate(page, url)
      return
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const restarted = RESTART_ERROR.test(msg) || /Timeout \d+ms exceeded/.test(msg)
      if (!restarted || attempt >= 3) throw err
      console.log(`[e2e] ${url}: Dev-Server nicht erreichbar (Versuch ${attempt}) – warte auf Neustart`)
      await waitForServer(page)
    }
  }
}

/** Seiten und API-Routen, die die Smoke-Tests nutzen – einmal vorab kompilieren lassen. */
export const WARMUP_PATHS = [
  '/',
  '/login',
  '/urlaube',
  '/packliste',
  '/api/auth/me',
  '/api/vacations',
  '/api/packing-items?vacationId=warmup',
  '/api/main-categories',
  '/api/categories',
  // Packliste lädt beim Öffnen zusätzlich diese Routen
  '/api/mitreisende',
  '/api/mitreisende?vacationId=warmup',
  '/api/equipment-items',
  '/api/transport-vehicles',
  '/api/rastplaetze',
  '/api/attention?count=1',
  '/api/suggestions?count=1',
  '/api/profile/push-settings',
  '/api/profile/reise-gps',
  '/api/push/subscribe',
]

/** Test-Zugang für die frische E2E-DB (nur lokal, keine echten Daten). */
export const ADMIN = {
  email: 'e2e-admin@example.test',
  password: 'e2e-passwort-123',
}

export const AUTH_FILE = 'e2e/.auth/admin.json'

/** Eindeutiger Namenszusatz, damit Wiederholungen (retries) nicht kollidieren. */
export function unique(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}`
}

/** JSON-POST/PUT mit Statusprüfung; liefert den geparsten Body. */
export async function apiJson<T = Record<string, unknown>>(
  request: APIRequestContext,
  method: 'POST' | 'PUT',
  url: string,
  data: unknown
): Promise<T> {
  const res = await request.fetch(url, { method, data })
  const body = await res.text()
  expect(res.ok(), `${method} ${url} → ${res.status()}: ${body}`).toBeTruthy()
  return JSON.parse(body) as T
}

/** Macht den E2E-Admin in der E2E-DB zum Betreiber (1) bzw. nimmt ihm das Recht wieder (0) */
export function setzeBetreiber(wert: 0 | 1) {
  const wrangler = join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js')
  execFileSync(
    process.execPath,
    [wrangler, 'd1', 'execute', 'camping-db-e2e', '--local', '--env', 'e2e', '--command',
      `UPDATE users SET ist_betreiber = ${wert} WHERE email = '${ADMIN.email}'`],
    { stdio: 'ignore', env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' } }
  )
}
