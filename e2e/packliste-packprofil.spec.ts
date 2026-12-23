import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Packliste im Seitenrahmen, Packprofil als Randspalte bzw. Schublade (#508). */
test.use({ serviceWorkers: 'block' })

const bild = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png` })
  }
}

test('Packliste: Packprofil neben der Liste, unter 1280 px als Schublade', async ({ page, request }) => {
  type MitId = { data: { id: string } }
  const post = async (url: string, data: unknown) => (await apiJson<MitId>(request, 'POST', url, data)).data.id
  const haushalt = await post('/api/mitreisenden-gruppen', { name: unique('A-Haushalt'), urlaubStandardMitnehmen: true })
  const nachbarn = await post('/api/mitreisenden-gruppen', { name: unique('Z-Nachbarn') })
  const [anna, ben] = [unique('Anna'), unique('Ben')]
  const annaId = await post('/api/mitreisende', { name: anna, gruppeId: haushalt })
  const benId = await post('/api/mitreisende', { name: ben, gruppeId: haushalt })
  const carlaId = await post('/api/mitreisende', { name: unique('Carla'), gruppeId: nachbarn })

  const kategorien: string[] = []
  for (const titel of ['Wohnen', 'Küche']) {
    const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique(titel) })
    const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', { titel: `${titel} klein`, hauptkategorieId: hk.id })
    kategorien.push(kat.id)
  }
  const titel = unique('Profiltest')
  const vacationId = await post('/api/vacations', { titel, startdatum: '2027-07-01', enddatum: '2027-07-08' })
  await apiJson(request, 'PUT', '/api/mitreisende', { vacationId, mitreisendeIds: [annaId, benId, carlaId] })
  const eintrag = (was: string, mitreisende?: string[], kategorieId = kategorien[0]) =>
    apiJson(request, 'POST', '/api/packing-items', { vacationId, temporary: true, was, kategorieId, mitreisende })
  await eintrag('Schlafsack', [annaId, benId])
  await eintrag('Lesebrille', [annaId])
  for (let i = 1; i <= 14; i++) await eintrag(`Heringe ${i}`)
  await eintrag('Topf', undefined, kategorien[1])

  await page.setViewportSize({ width: 2200, height: 900 })
  await gotoHydrated(page, `/packliste?vacation=${vacationId}`)
  await expect(page.getByText('Schlafsack').first()).toBeVisible({ timeout: 60_000 })

  // Rahmen: Titel an der gemeinsamen Kante, Randspalte endet bei 1280 px, FAB daneben
  const profil = page.getByRole('region', { name: 'Packprofil' })
  const fab = page.getByRole('button', { name: 'Gegenstände hinzufügen' })
  expect((await page.locator('[data-page-header] h1').boundingBox())!.x).toBe(312)
  const spalte = (await profil.boundingBox())!
  expect(spalte.width).toBe(320)
  expect(spalte.x + spalte.width).toBe(312 + 1280)
  expect((await fab.boundingBox())!.x).toBe(312 + 1280 + 24)
  await expect(page.getByRole('button', { name: 'Packprofil', exact: true })).toBeHidden()

  // „Alle“ gewählt; Packstand je Person folgt der Auswahl nicht
  const alle = profil.getByRole('button', { name: /^Alle/ })
  const zeileAnna = profil.getByRole('button', { name: new RegExp(anna) })
  await expect(alle).toHaveAttribute('aria-pressed', 'true')
  await expect(zeileAnna).toContainText('0 / 2')
  await bild(page, 'pc-2200')
  await zeileAnna.click()
  await expect(zeileAnna).toHaveAttribute('aria-pressed', 'true')
  await expect(alle).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('checkbox', { name: /Lesebrille/ }).first().click()
  await expect(zeileAnna).toContainText('1 / 2')

  // Weitere Haushalte bleiben erreichbar
  await profil.getByRole('button', { name: /Z-Nachbarn/ }).click()
  await expect(profil.getByRole('button', { name: /Carla/ })).toBeVisible()
  await page.setViewportSize({ width: 1700, height: 900 })
  await bild(page, 'pc-1700-person')

  // Niedriges Fenster: Die Karten scrollen mit der Liste bis zur letzten Einstellung
  await page.setViewportSize({ width: 1280, height: 600 })
  const ansicht = page.getByRole('region', { name: 'Ansicht' })
  await bild(page, 'pc-1280-oben')
  await ansicht.getByRole('button').last().scrollIntoViewIfNeeded()
  const unten = (await ansicht.boundingBox())!
  expect(unten.y + unten.height).toBeLessThanOrEqual(600)
  const fabBox = (await fab.boundingBox())!
  expect(fabBox.x + fabBox.width).toBeLessThan(unten.x)
  await bild(page, 'pc-1280-unten')

  // Unter 1280 px: Schublade von rechts mit denselben Karten
  for (const [name, width, height] of [['tablet', 1100, 800], ['mobil', 390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await expect(profil).toHaveCount(0)
    await bild(page, `${name}-liste`)
    await page.getByRole('button', { name: 'Packprofil', exact: true }).click()
    await expect(profil).toBeVisible()
    await bild(page, `${name}-schublade`)
    await page.keyboard.press('Escape')
    await expect(profil).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }

  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.getByRole('button', { name: 'Packprofil', exact: true }).click()
    await bild(page, 'mobil-dunkel')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1700, height: 900 })
    await bild(page, 'pc-dunkel')
  }
})
