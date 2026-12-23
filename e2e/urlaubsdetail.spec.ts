import { expect, test, type Page } from '@playwright/test'
import { encodeGooglePolyline } from '../src/lib/route-polyline'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Urlaubs-Detail: Reiseplan und Auswahl im gemeinsamen Rahmen, kompakte Landkarte (#508). */
test.use({ serviceWorkers: 'block' })

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)
const HEIMAT = { lat: 51.31, lng: 9.48 }
const SEE = { lat: 47.65, lng: 9.4 }
const WALD = { lat: 48.3, lng: 8.2 }

const bild = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.waitForTimeout(1500) // Übergänge und Kartenkacheln abwarten
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png`, fullPage: true })
  }
}

test('Urlaubs-Detail: Reiseplan im Rahmen, kompakte Landkarte', async ({ page, request }) => {
  const platz = async (name: string, ort: string, punkt: { lat: number; lng: number }) =>
    (
      await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
        name: unique(name),
        land: 'Deutschland',
        ort,
        platz_typ: 'Urlaubsplatz',
        ...punkt,
      })
    ).data.id
  const see = await platz('Campingplatz Seeblick', 'Friedrichshafen', SEE)
  const wald = await platz('Waldcamping Schwarzwald', 'Wolfach', WALD)
  const titel = unique('Sommer am See')
  const urlaub = (
    await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
      titel,
      startdatum: '2027-07-01',
      enddatum: '2027-07-14',
    })
  ).data.id
  await apiJson(request, 'PUT', '/api/vacations/campingplaetze', {
    urlaubId: urlaub,
    stays: [
      { campingplatzId: see, startDatum: '2027-07-01', endDatum: '2027-07-09' },
      { campingplatzId: wald, startDatum: '2027-07-09', endDatum: '2027-07-14' },
    ],
  })

  // Heimat, Strecken, Wetter und Kartenkacheln kommen aus dem Test
  const strecke = (punkte: { lat: number; lng: number }[]) => encodeGooglePolyline(punkte)
  const json = (url: string | RegExp, data: object) =>
    page.route(url, (r) => r.fulfill({ json: { success: true, data } }))
  await json('**/api/profile/home-location', { heimat_adresse: 'Kassel', heimat_lat: HEIMAT.lat, heimat_lng: HEIMAT.lng })
  await json('**/api/routes/campingplatz', {
    distanceKm: 512,
    durationMinutes: 330,
    provider: 'google',
    encodedPolyline: strecke([HEIMAT, { lat: 49.8, lng: 9.9 }, SEE]),
    returnEncodedPolyline: strecke([WALD, { lat: 49.9, lng: 8.6 }, HEIMAT]),
  })
  await json('**/api/routes/segment', {
    distanceKm: 158,
    durationMinutes: 135,
    provider: 'google',
    encodedPolyline: strecke([SEE, { lat: 47.9, lng: 8.6 }, WALD]),
  })
  await json(/\/api\/weather\?/, {
    kind: 'climate',
    climate: { fromYear: 2022, toYear: 2026, tripDays: 9, avgTempMax: 25, avgTempMin: 15, rainDayShare: 0.33, avgSunshineHours: 9 },
  })
  if (!process.env.E2E_SCREENSHOT_DIR) await page.route('**/*.tile.openstreetmap.de/**', (r) => r.fulfill({ contentType: 'image/png', body: PNG }))

  await page.setViewportSize({ width: 2200, height: 1100 })
  await gotoHydrated(page, `/urlaube/${urlaub}`)
  const plan = page.getByRole('region', { name: 'Reiseplan', exact: true })
  const details = page.getByRole('complementary', { name: 'Details zur Auswahl' })
  const karte = page.getByRole('button', { name: `Karte vergrößern: ${titel}` })
  await expect(details).toContainText('Station 1 von 2', { timeout: 60_000 })
  await expect(plan).toContainText('158 km')
  await expect(karte).toBeVisible()
  await bild(page, 'pc-2200')

  // Rahmen: links 32 px neben der Navigation, höchstens 1280 px; Landkarte wächst nicht mit dem Fenster
  const box = async (l: typeof plan) => (await l.boundingBox())!
  expect((await box(plan)).x).toBe(312)
  const rechts = await box(details)
  expect(rechts.x + rechts.width).toBe(312 + 1280)
  expect((await box(karte)).height).toBeLessThanOrEqual(240)
  await expect(page.locator('[data-page-header]').getByRole('link', { name: 'Zur Liste' })).toHaveAttribute('href', '/urlaube')

  // Fahrtabschnitt auswählen; große Karte weiterhin im Dialog
  await plan.getByRole('link', { name: /158 km/ }).click()
  await expect(details).toContainText('2 h 15 min')
  await bild(page, 'pc-abschnitt')
  await karte.click()
  await expect(page.getByRole('dialog')).toContainText(`Route: ${titel}`)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  for (const width of [1280, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(async () => (await box(details)).x + (await box(details)).width).toBe(width - 32)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    // Buttons bleiben innerhalb der Karte
    const adac = await box(details.getByRole('button', { name: 'ADAC' }))
    expect(adac.x + adac.width).toBeLessThanOrEqual(width - 32 - 20)
    await bild(page, `breite-${width}`)
  }

  // Tablet und Smartphone: Reiseplan allein, Karte auf Wunsch, Station als eigene Ansicht
  await page.setViewportSize({ width: 800, height: 900 })
  await page.goto(`/urlaube/${urlaub}`)
  await page.getByRole('button', { name: 'Karte', exact: true }).click()
  await expect(karte).toBeVisible()
  expect((await box(karte)).height).toBeLessThanOrEqual(240)
  await bild(page, 'breite-800')

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await box(plan)).width).toBe(390 - 32)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await bild(page, 'mobil')
  await plan.getByRole('link', { name: /Seeblick/ }).click()
  await expect(page.getByText('Station 1 von 2')).toBeVisible()
  await bild(page, 'mobil-station')
  await page.getByRole('button', { name: 'Zurück zum Reiseplan' }).click()
  await expect(plan).toBeVisible()

  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.setViewportSize({ width: 1700, height: 1000 })
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await bild(page, 'pc-dunkel')
    await page.route(`**/api/vacations/${urlaub}`, () => {})
    await page.goto(`/urlaube/${urlaub}`)
    await bild(page, 'laden')
  }
})
