import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

test('Neue Kategorie erscheint sofort – auch wenn das Nachladen scheitert (#431)', async ({ page }) => {
  const haupt = unique('Haupt')
  const neu = unique('Neue Kategorie')
  await apiJson(page.request, 'POST', '/api/main-categories', { titel: haupt, reihenfolge: 0 })

  await gotoHydrated(page, '/einstellungen/kategorien')
  const karte = page.locator('div.rounded-lg.border', { has: page.getByText(haupt, { exact: true }) })
  await karte.getByRole('button', { name: '+ Unterkategorie hinzufügen' }).click()

  // Ab hier scheitert das Lesen (wie ein 1102 des Workers) – das Schreiben klappt weiterhin
  await page.route('**/api/categories', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 503, body: 'überlastet' }) : route.continue()
  )
  const dialog = page.getByRole('dialog')
  await dialog.locator('#cat-titel').fill(neu)
  const nachladen = page.waitForResponse(
    (r) => r.url().endsWith('/api/categories') && r.request().method() === 'GET'
  )
  await dialog.getByRole('button', { name: /Erstellen|Speichern|Anlegen/ }).click()
  await nachladen
  await expect(dialog).toBeHidden()
  await expect(karte.getByText(neu, { exact: true })).toBeVisible()

  // Bleibt nach dem Neuladen erhalten
  await page.unroute('**/api/categories')
  await page.reload()
  await expect(page.getByText(neu, { exact: true })).toBeVisible()
})
