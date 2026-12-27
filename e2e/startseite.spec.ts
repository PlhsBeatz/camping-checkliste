import { expect, test } from '@playwright/test'
import { ADMIN, gotoHydrated } from './helpers'

/** Wählbare Startseite (#525). */
test.use({ serviceWorkers: 'block' })

const SPEICHER = 'campcheck.startseite'

test('Startseite: App-Start öffnet die Auswahl, „Heute“ bleibt über das Menü erreichbar', async ({ page, context }) => {
  await gotoHydrated(page, '/einstellungen/darstellung')
  const auswahl = page.getByRole('radiogroup', { name: 'Startseite' })
  await expect(auswahl.getByRole('radio', { name: 'Heute' })).toBeChecked({ timeout: 60_000 })
  await auswahl.getByRole('radio', { name: 'Packliste' }).click()
  await expect(auswahl.getByRole('radio', { name: 'Packliste' })).toBeChecked()
  // Für den nächsten Start ohne Netz vorgemerkt
  await expect
    .poll(() => page.evaluate(async () => !!(await (await caches.open('app-html')).match('/packliste'))))
    .toBe(true)
  // Auch auf schmalen Smartphones steht jede Beschriftung ganz da
  await page.setViewportSize({ width: 360, height: 900 })
  const gekuerzt = () =>
    auswahl.locator('span.truncate').evaluateAll((spans) =>
      spans
        .filter((span) => {
          // Textbreite messen; scrollWidth/clientWidth runden unterschiedlich
          const text = document.createRange()
          text.selectNodeContents(span)
          return text.getBoundingClientRect().width > span.getBoundingClientRect().width + 0.1
        })
        .map((span) => span.textContent)
    )
  // Die Seitenleiste fährt nach der Größenänderung erst aus
  await expect.poll(gekuerzt).toEqual([])
  if (process.env.E2E_SCREENSHOT_DIR) {
    for (const [name, width] of [['mobil', 360], ['pc', 1440]] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/startseite-${name}.png` })
    }
  }

  // Neuer Tab = neuer App-Start; jedes gezeichnete Bild auf eine sichtbare „Heute“-Seite prüfen
  const app = await context.newPage()
  await app.setViewportSize({ width: 1440, height: 900 })
  await app.addInitScript(() => {
    const pruefen = () => {
      const h1 = document.querySelector('[data-page-header] h1')
      if (h1?.textContent === 'Heute' && getComputedStyle(h1).visibility === 'visible')
        sessionStorage.setItem('test.heuteGesehen', '1')
      requestAnimationFrame(pruefen)
    }
    requestAnimationFrame(pruefen)
  })
  await gotoHydrated(app, '/')
  await expect(app).toHaveURL(/\/packliste/)
  expect(await app.evaluate(() => sessionStorage.getItem('test.heuteGesehen'))).toBeNull()

  await app.getByRole('link', { name: /HEUTE/ }).click()
  const titel = app.locator('[data-page-header] h1')
  await expect(titel).toHaveText('Heute', { timeout: 60_000 })
  await app.reload()
  await expect(titel).toHaveText('Heute', { timeout: 60_000 })
  expect(new URL(app.url()).pathname).toBe('/')
  // Zurück führt zur Packliste, nicht im Kreis
  await app.goBack()
  await expect(app).toHaveURL(/\/packliste/)

  // Direkter Link beim Start
  const direkt = await context.newPage()
  await gotoHydrated(direkt, '/ausruestung')
  expect(new URL(direkt.url()).pathname).toBe('/ausruestung')
})

test('Startseite: Einrichtung öffnet sich auch von dort', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'urlaube'), SPEICHER)
  await page.route('**/api/auth/me', async (route) => {
    const antwort = await route.fetch()
    const json = await antwort.json()
    const ziel = json.user ?? json.data?.user ?? json.data
    ziel.onboarding_offen = true
    await route.fulfill({ response: antwort, json })
  })
  await page.goto('/')
  await expect(page).toHaveURL(/\/einrichtung/, { timeout: 60_000 })
  // „Später“ gilt für die Sitzung: zurück in der App, ohne erneute Weiterleitung
  await page.getByRole('button', { name: 'Später weitermachen' }).click({ timeout: 60_000 })
  await expect(page).toHaveURL((url) => url.pathname === '/')
  await expect(page.getByRole('heading', { level: 1, name: 'Heute' })).toBeVisible({ timeout: 60_000 })
})

test.describe('Startseite nach der Anmeldung', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('öffnet die Auswahl', async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, 'urlaube'), SPEICHER)
    await gotoHydrated(page, '/')
    await expect(page).toHaveURL(/\/login/)
    await page.locator('#email').fill(ADMIN.email)
    await page.locator('#password').fill(ADMIN.password)
    await page.getByRole('button', { name: /anmelden/i }).click()
    await expect(page).toHaveURL(/\/urlaube$/, { timeout: 60_000 })
  })
})
