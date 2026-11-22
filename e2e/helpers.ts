import { expect, type APIRequestContext, type Page } from '@playwright/test'

/**
 * Seite öffnen und warten, bis React hydratisiert hat. Im Dev-Server kommt die Hydration spät –
 * ohne Warten verpuffen Klicks bzw. Formulare werden nativ abgeschickt.
 */
export async function gotoHydrated(page: Page, url: string): Promise<void> {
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
