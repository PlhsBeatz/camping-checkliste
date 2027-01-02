import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Meldungen: Erfolge unten in Grün, Fehler und Hinweise oben – je Ereignis nur eine. */
test.use({ serviceWorkers: 'block' })

const meldungen = (page: Page) => page.locator('[data-sonner-toast]')
const meldung = (page: Page, text: string) => meldungen(page).filter({ hasText: text })
const erfolg = (page: Page) => page.locator('[data-erfolgsmeldung]')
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
  await expect(erfolg(page)).toContainText('Checkliste angelegt')
  await expect(meldungen(page)).toHaveCount(0)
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
  await expect(erfolg(page)).toContainText('Optimierung angelegt')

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
  await expect(erfolg(page).getByRole('button', { name: 'Rückgängig' })).toBeVisible()
  await expect(erfolg(page)).not.toContainText('Wird gesendet')
  await expect(meldungen(page)).toHaveCount(0)

  await page.getByRole('button', { name: 'Neue Optimierung' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill(unique('Schlauch kürzen'))
  await dialog.getByRole('button', { name: 'Anlegen' }).click()
  await expect(erfolg(page)).toContainText('Optimierung angelegt')
  await expect(erfolg(page)).toContainText('Wird gesendet, sobald du wieder Netz hast')
  await expect(erfolg(page)).toHaveCount(1)
  await expect(meldungen(page)).toHaveCount(0)
  // Nichts verdecken: Die Meldung steht über dem Offline-Banner
  await page.waitForTimeout(600)
  const kasten = await erfolg(page).boundingBox()
  const banner = await page.locator('[data-unten-belegt]', { hasText: /offline/i }).first().boundingBox()
  expect(kasten!.y + kasten!.height).toBeLessThanOrEqual(banner!.y)
  await bild(page, 'offline')
  await context.setOffline(false)
})

test('Löschen: Meldung nennt die Sache und übersteht den Seitenwechsel', async ({ page, request }) => {
  const titel = unique('Haken')
  const { id } = await apiJson<{ id: string }>(request, 'POST', '/api/optimierungen', { titel })
  await gotoHydrated(page, `/tools/optimierungen/${id}`)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('menuitem', { name: 'Löschen' }).click()
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Löschen' }).click()
  await expect(page).toHaveURL(/\/tools\/optimierungen$/)
  await expect(erfolg(page)).toContainText('Optimierung gelöscht')
  await bild(page, 'geloescht')
})

test('Pflichtangabe fehlt: Hinweis am Feld, keine Meldung oben', async ({ page }) => {
  await gotoHydrated(page, '/tools/optimierungen')
  await page.getByRole('button', { name: 'Neue Optimierung' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Anlegen' }).click()
  const feld = dialog.getByRole('textbox').first()
  await expect(feld).toHaveAttribute('aria-invalid', 'true')
  await expect(feld).toBeFocused()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(meldungen(page)).toHaveCount(0)
  await bild(page, 'pflichtangabe')
  await feld.fill('Haken')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
})

test('Gestörter Server: Hinweis auf den Cache kommt einmal, nicht bei jedem Laden', async ({ page, request }) => {
  await apiJson(request, 'POST', '/api/optimierungen', { titel: unique('Markise') })
  await gotoHydrated(page, '/tools/optimierungen')
  await page.route('**/api/optimierungen', (r) => r.fulfill({ status: 500, json: { success: false } }))
  await gotoHydrated(page, '/tools/optimierungen')
  await expect(meldung(page, 'Eingeschränkte Verbindung')).toHaveCount(1)
  await bild(page, 'cache')
})

test('Einstellungen: Pflichtangaben am Feld, Serverfehler oben, keine Browser-Fenster', async ({ page }) => {
  let browserFenster = false
  page.on('dialog', (d) => {
    browserFenster = true
    void d.dismiss()
  })
  await gotoHydrated(page, '/einstellungen/tags')
  await page.getByRole('button', { name: 'Neue Tag-Kategorie oder neuer Tag' }).click()
  await page.getByText('Neue Kategorie', { exact: true }).click()
  const dialog = page.getByRole('dialog')
  const speichern = dialog.getByRole('button', { name: 'Erstellen' })
  await speichern.click()
  await expect(dialog.getByRole('alert')).toHaveText('Bitte einen Titel eingeben')
  await page.route('**/api/tag-kategorien', (r) =>
    r.request().method() === 'POST' ? r.fulfill({ status: 500, json: { success: false } }) : r.fallback()
  )
  await dialog.getByRole('textbox').fill('Scheitert')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await speichern.click()
  await expect(meldung(page, 'Fehler beim Speichern')).toBeVisible()
  await bild(page, 'einstellungen')
  expect(browserFenster).toBe(false)
})

test('Ausrüstung: Jede fehlende Pflichtangabe steht an ihrem Feld', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, '/ausruestung')
  await page.getByRole('button', { name: 'Gegenstand hinzufügen' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  await expect(dialog.getByText('Bitte eine Bezeichnung eingeben')).toBeVisible()
  await expect(dialog.getByText('Bitte eine Kategorie wählen')).toBeVisible()
  await bild(page, 'ausruestung-pflicht')
})
