import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

test('„Gepackt für“ wird vorgeschlagen, eigene Auswahl bleibt erhalten (#473)', async ({ page }) => {
  const kind = unique('Vorschlagskind')
  const gruppe = await apiJson<{ data: { id: string } }>(page.request, 'POST', '/api/mitreisenden-gruppen', { name: unique('Haushalt') })
  const { data: { id } } = await apiJson<{ data: { id: string } }>(page.request, 'POST', '/api/mitreisende', {
    name: kind,
    personentyp: 'kind',
    gruppe_id: gruppe.data.id,
  })
  // Antwort je Name festlegen – kein KI-Aufruf im Test
  await page.route('**/api/suggestions/category', async (route) => {
    const { name, gepackt_fuer } = route.request().postDataJSON() as { name: string; gepackt_fuer?: boolean }
    expect(gepackt_fuer).toBe(true)
    const vorschlag = name.startsWith('Schwimm')
      ? { mitreisenden_typ: 'ausgewaehlte', standard_mitreisende: [id] }
      : name.startsWith('Grill')
        ? { mitreisenden_typ: 'pauschal', standard_mitreisende: [] }
        : null
    await route.fulfill({
      json: { success: true, data: { kategorie_id: null, begruendung: '', quelle: 'ki', duplicate: null, gepackt_fuer: vorschlag } },
    })
  })

  await gotoHydrated(page, '/ausruestung')
  await page.getByRole('button', { name: 'Gegenstand hinzufügen' }).click()
  const dialog = page.getByRole('dialog')
  const was = dialog.locator('#add-eq-was')
  // Die Übersicht links zeigt, was unter „Packen“ gewählt ist
  const packen = dialog.getByRole('button', { name: /^Packen/ })
  const hinweis = dialog.getByText('„Gepackt für“ ist ein Vorschlag', { exact: false })
  await expect(packen).toContainText('Alle einzeln')

  await was.fill('Schwimmflügel')
  await expect(packen).toContainText(kind)
  await packen.click()
  await expect(dialog.getByRole('radio', { name: 'Bestimmte Personen' })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: kind })).toBeChecked()
  await expect(hinweis).toBeVisible()

  const gegenstand = dialog.getByRole('button', { name: /^Gegenstand/ })
  await gegenstand.click()
  await was.fill('Grill')
  await expect(packen).toContainText('Gemeinsam')
  await was.fill('Etwas Unklares')
  await expect(packen).toContainText('Alle einzeln')

  // Selbst gewählt: spätere Vorschläge ändern nichts mehr
  await packen.click()
  await dialog.getByRole('radio', { name: 'Gemeinsam' }).click()
  await gegenstand.click()
  const antwort = page.waitForResponse('**/api/suggestions/category')
  await was.fill('Schwimmbrille')
  await antwort
  await expect(packen).toContainText('Gemeinsam')
})
