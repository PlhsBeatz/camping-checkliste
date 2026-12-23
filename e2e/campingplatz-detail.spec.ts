import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Campingplatz-Detail: Fotos und Merkmale links, Lage und Anfahrt in der Randspalte (#508). */
test.use({ serviceWorkers: 'block' })

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

const bild = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.waitForTimeout(1500) // Übergänge und Kartenkacheln abwarten
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png`, fullPage: true })
  }
}

test('Campingplatz-Detail: Randspalte, kompakte Landkarte und Fotos', async ({ page, request }) => {
  const name = unique('Campingplatz Seeblick')
  const platz = (
    await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
      name,
      land: 'Deutschland',
      bundesland: 'Hessen',
      ort: 'Kassel',
      platz_typ: 'Urlaubsplatz',
      adresse: 'Uferweg 1, 34117 Kassel',
      webseite: 'https://seeblick.example/',
      video_link: 'https://video.example/1',
      platzplan_url: 'https://seeblick.example/plan.pdf',
      platzplan_hinweis: 'Reihe am Wasser zuerst anfragen.',
      pros: ['Direkter Zugang zum See', 'Große, ebene Stellplätze'],
      cons: ['Straße am Nordrand hörbar'],
      lat: 51.31,
      lng: 9.49,
    })
  ).data.id
  for (let i = 0; i < 6; i++) {
    const res = await request.post(`/api/campingplaetze/${platz}/fotos`, {
      multipart: { file: { name: 'pixel.png', mimeType: 'image/png', buffer: PNG } },
    })
    expect(res.status()).toBe(201)
  }
  const urlaub = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('Seeurlaub'),
    startdatum: '2027-07-01',
    enddatum: '2027-07-08',
  })
  await apiJson(request, 'PUT', '/api/vacations/campingplaetze', {
    urlaubId: urlaub.data.id,
    stays: [{ campingplatzId: platz }],
  })

  // Fremde Dienste nicht aufrufen: Fahrt und Kartenkacheln kommen aus dem Test
  await page.route('**/api/routes/campingplatz', (r) =>
    r.fulfill({ json: { success: true, data: { distanceKm: 312, durationMinutes: 220, provider: 'google' } } })
  )
  if (!process.env.E2E_SCREENSHOT_DIR) await page.route('**/*.tile.openstreetmap.de/**', (r) => r.fulfill({ contentType: 'image/png', body: PNG }))
  let farbe = 0
  await page.route('**/api/campingplaetze/fotos/*/image**', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="hsl(${(farbe += 50)} 35% 60%)"/><path d="M0 600 300 200 520 450 650 300 800 600z" fill="#0004"/></svg>`,
    })
  )

  await page.setViewportSize({ width: 2200, height: 900 })
  await gotoHydrated(page, `/campingplaetze/${platz}`)
  const bereich = (titel: string) => page.getByRole('region', { name: titel, exact: true })
  const box = async (titel: string) => (await bereich(titel).boundingBox())!
  const karte = page.getByRole('button', { name: /Karte vergrößern/ })
  await expect(bereich('Lage und Anfahrt')).toContainText('312 km · 3 h 40 min', { timeout: 60_000 })
  await expect(karte).toBeVisible()
  await expect(page.locator('[data-page-header]')).toContainText('Kassel, Deutschland (Hessen) · Urlaubsplatz')
  await bild(page, 'pc-2200')

  // Rahmen: Pfeil am linken Rand, Randspalte 320 px, Landkarte wächst nicht mit dem Fenster
  expect((await box('Fotos')).x).toBe(312)
  expect((await box('Lage und Anfahrt')).x + (await box('Lage und Anfahrt')).width).toBe(312 + 1280)
  expect((await box('Lage und Anfahrt')).width).toBe(320)
  expect((await karte.boundingBox())!.height).toBe(220)

  // Vier Fotos und das Video, die übrigen über „+2“ in der Vollbildansicht
  await expect(bereich('Fotos').getByRole('button')).toHaveCount(4)
  await expect(bereich('Fotos').getByRole('link', { name: 'Video' })).toBeVisible()
  await bereich('Fotos').getByRole('button', { name: /2 weitere Fotos/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Große Karte weiterhin im Dialog
  await karte.click()
  await expect(page.getByRole('dialog')).toContainText('Lage:')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  for (const width of [1280, 1024, 800]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await bild(page, `breite-${width}`)
  }

  // Smartphone: Lage direkt nach den Fotos, kein seitliches Scrollen
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await box('Lage und Anfahrt')).y).toBeGreaterThan((await box('Fotos')).y)
  expect((await box('Lage und Anfahrt')).y).toBeLessThan((await box('Vor- und Nachteile')).y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await bild(page, 'mobil')
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.setViewportSize({ width: 1700, height: 900 })
    await bild(page, 'pc-dunkel')
  }

  await page.setViewportSize({ width: 1700, height: 900 })
  await page.getByRole('link', { name: '1 Urlaub an diesem Platz' }).click()
  await expect(page).toHaveURL(new RegExp(`/urlaube\\?campingplatz=${platz}`))
})
