import { expect, test } from '@playwright/test'
import { apiJson, unique } from './helpers'

/**
 * Einladung mit neuem Konto: Nach „Konto erstellen und anmelden“ ist die Person wirklich angemeldet –
 * die App lädt mit ihrem Konto, und auch nach einem Neuladen bleibt sie angemeldet (keine Login-Seite).
 */
test('Einladung annehmen mit neuem Konto meldet dauerhaft an', async ({ request, browser, baseURL }) => {
  const gruppe = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/mitreisenden-gruppen', { name: unique('Haushalt') })
  const person = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/mitreisende', {
    name: unique('Nora'),
    gruppeId: gruppe.data.id,
  })
  const einladung = await apiJson<{ token: string }>(request, 'POST', '/api/auth/invite', { mitreisenderId: person.data.id, role: 'member' })

  const kontext = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  const page = await kontext.newPage()
  try {
    await page.goto(`/einladung/${einladung.token}`)
    const email = `nora-${Date.now().toString(36)}@example.test`
    await page.getByLabel('E-Mail').fill(email)
    await page.getByLabel('Passwort', { exact: true }).fill('nora-passwort-123')
    await page.getByLabel('Passwort bestätigen').fill('nora-passwort-123')
    await page.getByRole('button', { name: 'Konto erstellen und anmelden' }).click()

    await page.waitForURL((u) => !u.pathname.startsWith('/einladung'))
    // Ohne Neuladen: die App kennt das neue Konto (Auth-Zustand frisch geladen) …
    await expect(page.getByRole('link', { name: 'Einstellungen' }).first()).toBeVisible({ timeout: 15_000 })
    await page.getByRole('link', { name: 'Einstellungen' }).first().click()
    await page.waitForLoadState('networkidle')
    await expect(page).not.toHaveURL(/\/login/)
    // Angemeldet: /api/auth/me liefert das neue Konto
    await expect
      .poll(async () => (await page.request.get('/api/auth/me')).status(), { timeout: 15_000 })
      .toBe(200)
    await page.reload()
    await page.waitForLoadState('networkidle')
    expect(new URL(page.url()).pathname).not.toBe('/login')
    const me = (await (await page.request.get('/api/auth/me')).json()) as { user?: { email: string } }
    expect(me.user?.email).toBe(email)
  } finally {
    await kontext.close()
  }
})
