import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

test.use({ serviceWorkers: 'block' })

test('Packliste: mehrere auswählen und nur die Anzahl ändern', async ({ page, request }) => {
  type MitId = { data: { id: string } }
  const post = async (url: string, data: unknown) => (await apiJson<MitId>(request, 'POST', url, data)).data.id
  const gruppeId = await post('/api/mitreisenden-gruppen', { name: unique('Haushalt') })
  const person = await post('/api/mitreisende', { name: unique('Dora'), gruppeId })
  const { id: haupt } = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('Zelten') })
  const { id: kategorieId } = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('Zelten klein'),
    hauptkategorieId: haupt,
  })
  const vacationId = await post('/api/vacations', {
    titel: unique('Mehrfachtest'),
    startdatum: '2031-07-01',
    enddatum: '2031-07-08',
  })
  await apiJson(request, 'PUT', '/api/mitreisende', { vacationId, mitreisendeIds: [person] })
  for (const was of ['Heringe', 'Hammer', 'Plane']) {
    await apiJson(request, 'POST', '/api/packing-items', { vacationId, temporary: true, was, kategorieId })
  }

  await gotoHydrated(page, `/packliste?vacation=${vacationId}`)
  await expect(page.getByText('Heringe').first()).toBeVisible({ timeout: 60_000 })

  // Langer Druck startet die Auswahl
  await page.getByText('Heringe').first().hover()
  await page.mouse.down()
  await expect(page.getByRole('button', { name: 'Auswahl beenden' })).toBeVisible()
  await page.mouse.up()
  await expect(page.getByText('1 Eintrag', { exact: true })).toBeVisible()
  await page.locator('button[aria-pressed="false"].rounded-full').first().click()
  await expect(page.getByText('2 Einträge', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('checkbox', { name: 'Anzahl ändern' }).click()
  await dialog.locator('input[type="number"], input[inputmode="numeric"]').first().fill('7')
  await dialog.getByRole('button', { name: 'Änderungen übernehmen' }).click()
  await expect(dialog).toBeHidden()

  const anzahlen = async () => {
    const res = await request.get(`/api/packing-items?vacationId=${vacationId}`)
    const json = (await res.json()) as { data: { was: string; anzahl: number }[] }
    return json.data.map((i) => i.anzahl).sort()
  }
  await expect.poll(anzahlen).toEqual([1, 7, 7])
})
