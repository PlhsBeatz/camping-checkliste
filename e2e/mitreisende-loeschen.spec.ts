import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/**
 * #405: Löschen einer Person mit verknüpftem Konto – ein Dialog mit den Optionen
 * „Zugang entziehen“ und „Person löschen“ (Person nur zusammen mit dem Zugang).
 */
test('Person mit Konto: Zugang entziehen und Person löschen', async ({ page, request, playwright, baseURL }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  const gruppe = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/mitreisenden-gruppen', { name: unique('Haushalt') })
  const name = unique('Lotte')
  const person = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/mitreisende', { name, gruppeId: gruppe.data.id })
  const einladung = await apiJson<{ token: string }>(request, 'POST', '/api/auth/invite', { mitreisenderId: person.data.id, role: 'member' })

  // Eingeladene Person legt ein Konto an
  const email = `lotte-${Date.now().toString(36)}@example.test`
  const anonym = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  try {
    const res = await anonym.post('/api/auth/accept-invite', { data: { token: einladung.token, email, password: 'lotte-passwort-123' } })
    expect(res.status(), await res.text()).toBe(200)
  } finally {
    await anonym.dispose()
  }

  await gotoHydrated(page, '/einstellungen/mitreisende')
  const zeile = page.locator('div.p-3.border.rounded-lg', { hasText: name }).filter({ hasText: email })
  await zeile.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await expect(page.getByRole('menuitem', { name: 'Aus Team entfernen' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Löschen' }).click()

  const dialog = page.getByRole('dialog', { name: 'Mitreisenden löschen' })
  await expect(dialog.getByText(`ist das Benutzerkonto ${email} verknüpft`, { exact: false })).toBeVisible()
  const zugang = dialog.getByRole('checkbox', { name: 'Zugang zu diesem Team entziehen' })
  const loeschen = dialog.getByRole('checkbox', { name: `Person „${name}“ endgültig löschen` })
  // Ohne Auswahl nichts zu bestätigen
  await expect(dialog.getByRole('button', { name: 'Zugang entziehen' })).toBeDisabled()
  await loeschen.check()
  await expect(zugang).toBeChecked()
  await expect(zugang).toBeDisabled()
  await page.screenshot({ path: 'test-results/mitreisende-loeschen-dialog.png' })
  await dialog.getByRole('button', { name: 'Zugang entziehen und Person löschen' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByText(name)).toHaveCount(0)
  expect(errors).toEqual([])
})
