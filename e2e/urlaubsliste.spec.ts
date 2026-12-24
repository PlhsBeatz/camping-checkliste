import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Urlaubsliste: nächster Urlaub groß, weitere als Kachel, vergangene je Jahr, Statistik, Filter auf einen Platz. */
const JAHR = new Date().getFullYear()

// Sonst laufen Anfragen im gebauten Worker am Mitschnitt und an `page.route` vorbei
test.use({ serviceWorkers: 'block' })

test('Urlaubsliste: nächster, weitere und vergangene Urlaube', async ({ page, request }) => {
  const anlegen = async (titel: string, startdatum: string, enddatum: string) =>
    (await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', { titel, startdatum, enddatum })).data.id

  const spaet = unique('Weit weg')
  // Eigene Jahre, damit Urlaube anderer Tests nicht stören
  const alt1 = unique('Alte Bretagne')
  const alt2 = unique('Alte Ostsee')
  const spaetId = await anlegen(spaet, `${JAHR + 3}-08-01`, `${JAHR + 3}-08-10`)
  await anlegen(unique('Noch weiter weg'), `${JAHR + 4}-08-01`, `${JAHR + 4}-08-10`)
  const altId = await anlegen(alt1, `${JAHR - 8}-08-02`, `${JAHR - 8}-08-23`)
  await anlegen(alt2, `${JAHR - 9}-05-17`, `${JAHR - 9}-05-25`)
  const platz = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
    name: unique('Platz am Meer'),
    land: 'FR',
    ort: 'Crozon',
    platz_typ: 'Urlaubsplatz',
  })
  await apiJson(request, 'PUT', '/api/vacations/campingplaetze', {
    urlaubId: altId,
    stays: [{ campingplatzId: platz.data.id, startDatum: `${JAHR - 8}-08-02`, endDatum: `${JAHR - 8}-08-23` }],
  })

  // Im gebauten Worker: keine Detailseite vorab rendern, keine komplette Campingplatz-Liste (1102)
  const teuer: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (/^\/urlaube\/./.test(url.pathname) || url.pathname === '/api/campingplaetze') teuer.push(r.url())
  })
  await gotoHydrated(page, '/urlaube')
  await expect(page.getByRole('link', { name: 'Reiseplan' })).toBeVisible()
  expect(teuer).toEqual([])
  await expect(page.getByRole('heading', { name: 'Danach' })).toBeVisible()

  // Jahre klappen einzeln auf
  const jahr1 = page.getByRole('button', { name: new RegExp(`^${JAHR - 8} 1 Reise · 21 Nächte`) })
  const jahr2 = page.getByRole('button', { name: new RegExp(`^${JAHR - 9} 1 Reise · 8 Nächte`) })
  await jahr2.click()
  await expect(page.getByRole('link', { name: new RegExp(alt2) })).toBeVisible()
  await jahr1.click()
  await expect(page.getByRole('link', { name: new RegExp(alt1) })).toBeVisible()
  await expect(jahr2).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('link', { name: new RegExp(alt2) })).toHaveCount(0)

  // Seitenrahmen am PC: 32 px neben der Navigation (280 px), Statistik in der Randspalte, zusammen 1280 px
  await page.setViewportSize({ width: 1700, height: 900 })
  const karte = (await page.getByRole('region', { name: 'Vergangene Urlaube' }).boundingBox())!
  const titel = (await page.getByRole('heading', { name: 'Meine Urlaube' }).boundingBox())!
  const statistik = (await page.getByRole('region', { name: 'Bisher unterwegs' }).boundingBox())!
  expect(titel.x).toBe(312)
  expect(karte.x).toBe(312)
  expect(karte.width).toBe(936)
  expect(statistik.x + statistik.width).toBe(312 + 1280)
  expect(statistik.width).toBe(320)

  // Anlegen läuft auch am PC über den FAB, nicht über den Seitenkopf
  const fab = page.getByRole('button', { name: 'Neuer Urlaub' })
  await expect(fab).toHaveCount(1)
  const fabBox = (await fab.boundingBox())!
  expect(fabBox.x).toBeGreaterThan(1550)
  expect(fabBox.y).toBeGreaterThan(750)
  // Im großen Fenster bleibt alles stehen, der FAB direkt neben dem Rahmen
  await page.setViewportSize({ width: 2560, height: 900 })
  expect((await page.getByRole('region', { name: 'Bisher unterwegs' }).boundingBox())!.x).toBe(statistik.x)
  expect((await fab.boundingBox())!.x).toBe(312 + 1280 + 24)
  // Am Smartphone steht die Statistik ganz unten, kommende Urlaube bleiben oben
  await page.setViewportSize({ width: 390, height: 844 })
  const mobil = async (name: string) => (await page.getByRole('region', { name }).boundingBox())!
  // Die Seitenleiste fährt animiert ein – erst messen, wenn die volle Breite frei ist
  await expect.poll(async () => (await mobil('Danach')).width).toBe(390 - 32)
  expect((await mobil('Danach')).y).toBeLessThan((await mobil('Vergangene Urlaube')).y)
  expect((await mobil('Vergangene Urlaube')).y).toBeLessThan((await mobil('Bisher unterwegs')).y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.setViewportSize({ width: 1700, height: 900 })

  // Filter vom Campingplatz aus: nur dessen Urlaube, Jahr bereits offen
  await gotoHydrated(page, `/urlaube?campingplatz=${platz.data.id}`)
  await expect(page.getByRole('link', { name: new RegExp(alt1) })).toBeVisible()
  await expect(page.getByText(spaet)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Bisher unterwegs' })).toHaveCount(0)

  // Die große Karte öffnet auch neben dem Titel die Detailseite; ihre Buttons bleiben eigenständig
  await gotoHydrated(page, '/urlaube')
  const hero = page.locator('section[aria-labelledby="naechster-urlaub-titel"]')
  await hero.click({ position: { x: 12, y: 12 } })
  await expect(page).toHaveURL(/\/urlaube\/[^/?]+$/)
  await gotoHydrated(page, '/urlaube')
  await hero.getByRole('button', { name: 'Packliste' }).click()
  await expect(page).toHaveURL(/\/packliste\?vacation=/)

  // Löschen auf der Detailseite entfernt den Urlaub sofort aus der Liste
  await gotoHydrated(page, '/urlaube')
  await page.getByRole('link', { name: new RegExp(spaet) }).first().click()
  await expect(page).toHaveURL(new RegExp(`/urlaube/${spaetId}`))
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('menuitem', { name: 'Löschen' }).click()
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: /Löschen|Bestätigen/ }).click()
  await expect(page).toHaveURL(/\/urlaube$/)
  await expect(page.getByRole('heading', { name: 'Vergangene Urlaube' })).toBeVisible()
  await expect(page.getByText(spaet)).toHaveCount(0)
})

for (const { name, startInTagen } of [
  { name: 'geplant', startInTagen: 1 },
  { name: 'unterwegs', startInTagen: -1 },
]) {
  test(`Urlaubsliste: Mouseover auf der großen Karte (${name})`, async ({ page, request }) => {
    const start = new Date(Date.now() + startInTagen * 86_400_000).toISOString().slice(0, 10)
    const ende = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
    const titel = unique('Gleich los')
    const urlaub = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
      titel,
      startdatum: start,
      enddatum: ende,
    })
    const platz = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
      name: unique('Platz am Wald'),
      land: 'DE',
      ort: 'Kassel',
      platz_typ: 'Urlaubsplatz',
    })
    await apiJson(request, 'PUT', '/api/vacations/campingplaetze', {
      urlaubId: urlaub.data.id,
      stays: [{ campingplatzId: platz.data.id, startDatum: start, endDatum: ende }],
    })
    // Nur der eigene Urlaub: Im Gesamtlauf läge sonst einer aus anderen Tests auf der großen Karte
    const liste = (await (await request.get('/api/vacations')).json()) as { data: { id: string }[] }
    const nurEigener = { ...liste, data: liste.data.filter((v) => v.id === urlaub.data.id) }
    await page.route(/\/api\/vacations(\?|$)/, (r) => r.fulfill({ json: nurEigener }))
    try {
      await gotoHydrated(page, '/urlaube')
      const karte = page.getByRole('region', { name: titel })
      const platzFlaeche = karte.getByRole('list')
      await expect(platzFlaeche).toBeVisible()
      await expect(platzFlaeche).not.toHaveCSS('background-color', 'rgb(255, 255, 255)')
      const link = karte.locator('[data-kartenlink]')
      await link.hover()
      // Platz hebt sich vom Hover-Hintergrund ab (#520), Titel ohne Unterstreichung
      await expect(platzFlaeche).toHaveCSS('background-color', 'rgb(255, 255, 255)')
      await expect(karte).not.toHaveCSS('background-color', 'rgb(255, 255, 255)')
      await expect(link).toHaveCSS('text-decoration-line', 'none')
      if (startInTagen < 0) {
        // Kommende Reisetage im Balken bleiben sichtbar
        await expect(karte.locator('div[aria-hidden] > span').last()).toHaveCSS('background-color', 'rgb(255, 255, 255)')
      }
      if (process.env.E2E_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/urlaube-mouseover-${name}.png` })
    } finally {
      await request.delete(`/api/vacations?id=${urlaub.data.id}`)
    }
  })
}

test('Urlaubsliste: neue Buchungsmails als Hinweis', async ({ page }) => {
  // Ohne OPENROUTER_API_KEY (CI) ist das Modul aus – hier unabhängig von der Umgebung einschalten
  await page.route('**/api/auth/me', async (r) => {
    const res = await r.fetch()
    const json = (await res.json()) as { user: { module: string[] } }
    json.user.module = ['buchungsimport']
    await r.fulfill({ response: res, json })
  })
  await page.route('**/api/booking-import?count=1', (r) => r.fulfill({ json: { success: true, data: { count: 2 } } }))
  await gotoHydrated(page, '/urlaube')
  const hinweis = page.getByRole('region', { name: '2 neue Buchungsmails' })
  await expect(hinweis).toBeVisible()
  await hinweis.getByRole('button', { name: 'Jetzt prüfen' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})
