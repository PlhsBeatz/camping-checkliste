import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Pack-Status: Fahrzeuge nebeneinander mit Reserve, Fortschritt in der Randspalte (#508). */
test.use({ serviceWorkers: 'block' })

const bild = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.waitForTimeout(600) // Übergänge von Navigation und Farben abwarten
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png`, fullPage: true })
  }
}

test('Pack-Status: Reserve je Fahrzeug, Randspalte und Gewicht nachtragen', async ({ page, request }) => {
  const post = async (url: string, data: unknown) =>
    (await apiJson<{ data: { id: string } }>(request, 'POST', url, data)).data.id
  const gruppeId = await post('/api/mitreisenden-gruppen', { name: unique('Haushalt'), urlaubStandardMitnehmen: true })
  const fahrzeug = (name: string, daten: object) => post('/api/transport-vehicles', { name, gruppeId, ...daten })
  const wohnwagen = await fahrzeug('Wohnwagen', { fahrzeugtyp: 'wohnwagen', eigengewicht: 1200, zulGesamtgewicht: 1500 })
  const auto = await fahrzeug('Auto', { fahrzeugtyp: 'auto', eigengewicht: 1600, zulGesamtgewicht: 2100 })
  const anhaenger = await fahrzeug('Anhänger', { fahrzeugtyp: 'anhaenger', eigengewicht: 100, zulGesamtgewicht: 150 })
  const anna = await post('/api/mitreisende', { name: unique('Anna'), gruppeId, koerpergewicht: 70 })

  const vacationId = await post('/api/vacations', {
    titel: unique('Gewichtstest'),
    startdatum: '2027-07-01',
    enddatum: '2027-07-08',
  })
  await apiJson(request, 'PUT', '/api/mitreisende', { vacationId, mitreisendeIds: [anna] })
  await apiJson(request, 'PUT', '/api/vacations/transports', {
    vacationId,
    transportIds: [wohnwagen, auto, anhaenger],
    sitzTransportByMitreisender: { [anna]: auto },
  })

  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('Wohnen') })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', { titel: 'Möbel', hauptkategorieId: hk.id })
  const eintrag = async (was: string, transportId: string, gewicht?: number) => {
    const gegenstandId = await post('/api/equipment-items', {
      was,
      kategorie_id: kat.id,
      status: 'Normal',
      standard_anzahl: 1,
      mitreisenden_typ: 'pauschal',
      ...(gewicht ? { einzelgewicht: gewicht } : {}),
    })
    await apiJson(request, 'POST', '/api/packing-items', { vacationId, gegenstandId, anzahl: 1, transportId })
  }
  await eintrag('Vorzelt', wohnwagen, 280)
  await eintrag('Grill', auto, 20)
  await eintrag('Kiste', anhaenger, 62)
  await eintrag('Lichterkette', wohnwagen)
  for (const was of ['Hocker', 'Wäscheleine', 'Kehrset']) await eintrag(was, wohnwagen)
  await eintrag('Kühltasche', auto)

  await page.setViewportSize({ width: 2200, height: 900 })
  await gotoHydrated(page, `/pack-status?vacation=${vacationId}`)
  const karte = (name: string) => page.getByRole('region', { name, exact: true })
  await expect(karte('Wohnwagen')).toBeVisible({ timeout: 60_000 })

  // Reserve je Fahrzeug, geringe Reserve und Überladung auch als Text
  await expect(karte('Wohnwagen')).toContainText('20 kg')
  await expect(karte('Wohnwagen')).toContainText('Geringe Reserve')
  await expect(karte('Auto')).toContainText('410 kg')
  await expect(karte('Auto')).toContainText('70 kg')
  await expect(karte('Auto')).not.toContainText('Geringe Reserve')
  await expect(karte('Anhänger')).toContainText('-12 kg')
  await expect(karte('Anhänger')).toContainText('Überladung')
  await bild(page, 'pc-2200')

  // Rahmen und Randspalte wie auf den anderen Seiten, Fahrzeuge nebeneinander
  const box = async (name: string) => (await karte(name).boundingBox())!
  expect((await page.locator('[data-page-header] h1').boundingBox())!.x).toBe(312)
  expect((await box('Packfortschritt')).x + (await box('Packfortschritt')).width).toBe(312 + 1280)
  expect((await box('Packfortschritt')).width).toBe(320)
  expect((await box('Auto')).x === (await box('Wohnwagen')).x && (await box('Auto')).x === (await box('Anhänger')).x).toBe(false)

  // Gewicht nachtragen: Eintrag verschwindet, Reserve sinkt
  const offen = karte('Einträge ohne Gewicht')
  await offen.getByRole('button', { name: /Lichterkette/ }).click()
  await offen.getByLabel('Gewicht (Stück)').fill('3')
  await bild(page, 'pc-aufgeklappt')
  await offen.getByRole('button', { name: 'Speichern' }).click()
  await expect(offen.getByText('Lichterkette')).toHaveCount(0)
  await expect(karte('Wohnwagen')).toContainText('17 kg')

  await page.setViewportSize({ width: 1280, height: 900 })
  await bild(page, 'pc-1280')
  // Smartphone: Fortschritt vor den Einträgen ohne Gewicht, kein seitliches Scrollen
  await page.setViewportSize({ width: 390, height: 844 })
  // Alle Positionen in einem Zug messen: Nach dem Umbau kann sich die Scrollposition noch verschieben
  const reihenfolge = await page.evaluate(() =>
    ['Anhänger', 'Packfortschritt', 'Einträge ohne Gewicht'].map(
      (name) => document.querySelector(`section[aria-label="${name}"]`)?.getBoundingClientRect().y ?? NaN
    )
  )
  expect(reihenfolge).toEqual([...reihenfolge].sort((a, b) => a - b))
  expect(new Set(reihenfolge).size).toBe(3)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await bild(page, 'mobil')
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.setViewportSize({ width: 1700, height: 900 })
    await bild(page, 'pc-dunkel')
  }
})
