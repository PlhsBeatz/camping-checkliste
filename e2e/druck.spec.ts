import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Druckansicht der Packliste (#325): Optionen, Live-Vorschau, Gruppierung. */
test('Packliste-Druckansicht: Gruppierung und Voreinstellung', async ({ page, request }) => {
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', {
    titel: unique('Druck-HK'),
  })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: 'Küche',
    hauptkategorieId: hk.id,
  })
  const titel = unique('Drucktest')
  const vac = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel,
    startdatum: '2027-07-01',
    enddatum: '2027-07-08',
  })
  for (const was of ['Kochtopf', 'Spülmittel', 'Kaffeefilter']) {
    await apiJson(request, 'POST', '/api/packing-items', {
      vacationId: vac.data.id,
      temporary: true,
      was,
      kategorieId: kat.id,
    })
  }

  await gotoHydrated(page, `/packliste/druck?urlaub=${vac.data.id}`)
  await expect(page.getByRole('heading', { name: titel })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('Kochtopf')).toBeVisible()
  await expect(page.getByText(/0 von 3 gepackt/)).toBeVisible()
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/druck-kategorie.png`, fullPage: true })
  }

  await page.getByLabel('Gruppieren nach').click()
  await page.getByRole('option', { name: 'Transportmittel' }).click()
  await expect(page.getByRole('columnheader', { name: 'Ohne Transportmittel' })).toBeVisible()

  await page.getByLabel('Gruppieren nach').click()
  await page.getByRole('option', { name: 'Person' }).click()
  await expect(page.getByRole('columnheader', { name: 'Gemeinsam' })).toBeVisible()

  await page.getByRole('button', { name: 'Als Voreinstellung speichern' }).click()
  await page.getByLabel('Name').fill('Mein Test')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('combobox', { name: 'Voreinstellung' })).toHaveText(/Mein Test/)
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/druck-person.png`, fullPage: true })
    await page.emulateMedia({ media: 'print' })
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/druck-print.png`, fullPage: true })
  }
})
