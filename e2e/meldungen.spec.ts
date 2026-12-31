import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Meldungen in Checklisten und Optimierungen sind sichtbar – und je Ereignis nur einmal. */
test.use({ serviceWorkers: 'block' })

const meldungen = (page: Page) => page.locator('[data-sonner-toast]')
const meldung = (page: Page, text: string) => meldungen(page).filter({ hasText: text })
const bild = async (page: Page, name: string) => {
  if (!process.env.E2E_SCREENSHOT_DIR) return
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/meldungen-${name}.png` })
}

test('Checklisten: Erfolg, Fehler und fehlende Verbindung', async ({ page, context }) => {
  await gotoHydrated(page, '/tools/checklisten')
  const anlegen = async (titel: string) => {
    await page.getByRole('button', { name: 'Neue Checkliste' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill(titel)
    await dialog.getByRole('button', { name: 'Anlegen' }).click()
  }
  const titel = unique('Abfahrt')
  await anlegen(titel)
  await expect(meldung(page, 'Checkliste angelegt')).toBeVisible()
  await expect(page.getByText(titel)).toBeVisible()

  await page.route('**/api/checklisten', (r) =>
    r.request().method() === 'POST' ? r.fulfill({ status: 500, json: { success: false } }) : r.fallback()
  )
  await anlegen('Scheitert')
  await expect(meldung(page, 'Anlegen fehlgeschlagen')).toBeVisible()
  await bild(page, 'fehler')

  await page.unroute('**/api/checklisten')
  await context.setOffline(true)
  await page.getByRole('dialog').getByRole('button', { name: 'Anlegen' }).click()
  await expect(meldung(page, 'Keine Verbindung')).toBeVisible()
  await context.setOffline(false)
})

for (const [geraet, width] of [['PC', 1280], ['Smartphone', 390]] as const) {
  test(`Meldung wegklicken lässt den Dialog offen (${geraet})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await gotoHydrated(page, '/tools/checklisten')
    await page.route('**/api/checklisten', (r) =>
      r.request().method() === 'POST' ? r.fulfill({ status: 500, json: { success: false } }) : r.fallback()
    )
    await page.getByRole('button', { name: 'Neue Checkliste' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('Bleibt stehen')
    await dialog.getByRole('button', { name: 'Anlegen' }).click()
    const fehler = meldung(page, 'Anlegen fehlgeschlagen')
    await fehler.locator('[data-close-button]').click()
    await expect(fehler).toHaveCount(0)
    await page.waitForTimeout(500)
    await expect(dialog.getByRole('textbox')).toHaveValue('Bleibt stehen')
  })
}

test('Optimierungen: Anlegen und abgelehnte Änderung', async ({ page }) => {
  const titel = unique('Regal bauen')
  await gotoHydrated(page, '/tools/optimierungen')
  await page.getByRole('button', { name: 'Neue Optimierung' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill(titel)
  await dialog.getByRole('button', { name: 'Anlegen' }).click()
  await expect(meldung(page, 'Optimierung angelegt')).toBeVisible()

  await page.route('**/api/optimierungen/*', (r) =>
    r.request().method() === 'PUT' ? r.fulfill({ status: 400, json: { success: false } }) : r.fallback()
  )
  await page.getByRole('checkbox', { name: new RegExp(titel) }).click()
  await expect(meldung(page, 'Status konnte nicht gespeichert werden')).toBeVisible()
})

test('Optimierungen offline: Speichern wird bestätigt, Abhaken nicht doppelt gemeldet', async ({
  page,
  context,
  request,
}) => {
  const vorhanden = unique('Steckdose')
  await apiJson(request, 'POST', '/api/optimierungen', { titel: vorhanden })
  await gotoHydrated(page, '/tools/optimierungen')
  await expect(page.getByText(vorhanden)).toBeVisible()
  await context.setOffline(true)

  await page.getByRole('checkbox', { name: new RegExp(vorhanden) }).click()
  await expect(page.locator('[data-undo-toast]')).toBeVisible()
  await expect(meldungen(page)).toHaveCount(0)

  await page.getByRole('button', { name: 'Neue Optimierung' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill(unique('Schlauch kürzen'))
  await dialog.getByRole('button', { name: 'Anlegen' }).click()
  await expect(meldung(page, 'Offline gespeichert')).toBeVisible()
  await expect(meldungen(page)).toHaveCount(1)
  await bild(page, 'offline')
  await context.setOffline(false)
})

test('Gestörter Server: Hinweis auf den Cache kommt einmal, nicht bei jedem Laden', async ({ page, request }) => {
  await apiJson(request, 'POST', '/api/optimierungen', { titel: unique('Markise') })
  await gotoHydrated(page, '/tools/optimierungen')
  await page.route('**/api/optimierungen', (r) => r.fulfill({ status: 500, json: { success: false } }))
  await gotoHydrated(page, '/tools/optimierungen')
  await expect(meldung(page, 'Eingeschränkte Verbindung')).toHaveCount(1)
  await bild(page, 'cache')
})
