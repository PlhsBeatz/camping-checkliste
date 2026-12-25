import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Einstellungen → Darstellung: beschriftete, gruppierte Einträge (#522). */
test.use({ serviceWorkers: 'block' })

test('Darstellung: Farbschema zeigt die Auswahl und bleibt nach dem Neuladen', async ({ page }) => {
  await gotoHydrated(page, '/einstellungen/darstellung')
  const farbschema = page
    .getByRole('region', { name: 'Erscheinungsbild' })
    .getByRole('radiogroup', { name: 'Farbschema' })
  const hell = farbschema.getByRole('radio', { name: 'Hell' })
  const dunkel = farbschema.getByRole('radio', { name: 'Dunkel' })
  await expect(hell).toBeChecked({ timeout: 60_000 })

  await dunkel.click()
  await expect(dunkel).toBeChecked()
  await expect(hell).not.toBeChecked()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(dunkel).toBeChecked({ timeout: 60_000 })

  // Pfeiltaste wechselt die Auswahl; „System“ folgt dem Gerät
  await page.emulateMedia({ colorScheme: 'light' })
  await dunkel.focus()
  await page.keyboard.press('ArrowRight', { delay: 50 })
  await expect(farbschema.getByRole('radio', { name: 'System' })).toBeChecked()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
})

test('Darstellung: Packhinweise bleiben nach dem Umschalten gespeichert', async ({ page }) => {
  await gotoHydrated(page, '/einstellungen/darstellung')
  const schalter = page
    .getByRole('region', { name: 'Urlaube' })
    .getByRole('switch', { name: 'Packhinweise zum Wetter' })
  await expect(schalter).toBeChecked({ timeout: 60_000 })
  await schalter.click()
  await page.reload()
  await expect(schalter).not.toBeChecked({ timeout: 60_000 })
})

test('Darstellung: Standard für „Gepacktes ausblenden“ gilt je Urlaub, bis dort umgestellt wird (#524)', async ({
  page,
  request,
}) => {
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('Küche') })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: 'Küche klein',
    hauptkategorieId: hk.id,
  })
  // Zwei Einträge, damit nach dem Abhaken noch einer offen ist
  const urlaub = async (name: string) => {
    const { data } = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
      titel: unique(name),
      startdatum: '2027-08-01',
      enddatum: '2027-08-08',
    })
    for (const was of ['Topf', 'Pfanne'])
      await apiJson(request, 'POST', '/api/packing-items', {
        vacationId: data.id,
        temporary: true,
        was,
        kategorieId: kat.id,
      })
    return data.id
  }
  const [a, b] = [await urlaub('Standard A'), await urlaub('Standard B')]
  await page.setViewportSize({ width: 1440, height: 900 })

  await gotoHydrated(page, '/einstellungen/darstellung')
  const schalter = page
    .getByRole('region', { name: 'Packliste' })
    .getByRole('switch', { name: 'Gepacktes ausblenden' })
  await expect(schalter).toBeChecked({ timeout: 60_000 })
  await schalter.click()
  await expect(schalter).not.toBeChecked()

  // „Ansicht“: letzte Auswahl ist „Gepacktes“
  const ansicht = page.getByRole('region', { name: 'Ansicht' })
  const anzeigen = ansicht.getByRole('button', { name: 'Anzeigen' }).last()
  const ausblenden = ansicht.getByRole('button', { name: 'Ausblenden' }).last()
  await gotoHydrated(page, `/packliste?vacation=${a}`)
  await expect(anzeigen).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
  // Abgehaktes bleibt stehen, bis hier ausgeblendet wird
  const topf = page.getByRole('checkbox', { name: /Topf/ }).first()
  await topf.click()
  await expect(topf).toBeChecked()
  await page.waitForTimeout(1000)
  await expect(topf).toBeVisible()
  await ausblenden.click()
  await expect(ausblenden).toHaveAttribute('aria-pressed', 'true')
  await expect(topf).toBeHidden()

  const wechseln = (id: string) =>
    page.evaluate((ziel) => {
      window.history.pushState(null, '', `/packliste?vacation=${ziel}`)
      window.dispatchEvent(new Event('packlist-url-query'))
    }, id)
  // Wechsel ohne Neuladen: B hat keine eigene Auswahl, A behält seine
  await wechseln(b)
  await expect(anzeigen).toHaveAttribute('aria-pressed', 'true')
  await wechseln(a)
  await expect(ausblenden).toHaveAttribute('aria-pressed', 'true')

  await gotoHydrated(page, '/einstellungen/darstellung')
  await expect(schalter).not.toBeChecked({ timeout: 60_000 })
  if (process.env.E2E_SCREENSHOT_DIR) {
    for (const [name, width] of [['pc', 1440], ['mobil', 360]] as const) {
      await page.setViewportSize({ width, height: 800 })
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/darstellung-${name}.png` })
    }
  }
})
