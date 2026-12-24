import { expect, test, type Page } from '@playwright/test'
import { gotoHydrated } from './helpers'

/** Heute: Urlaub und Packliste als große Kacheln, darunter die Aufgaben (#508). Feed kommt aus dem Test. */
test.use({ serviceWorkers: 'block' })

const eintrag = (key: string, kind: string, title: string, reason: string, extra: object = {}) => ({
  key,
  kind,
  title,
  reason,
  risk: null,
  href: '/tools/wartung',
  score: 1,
  dueYmd: null,
  sicherheitsrelevant: false,
  snoozeAllowed: true,
  adminOnly: false,
  ...extra,
})

const FEED = {
  generatedAt: '2027-06-20T08:00:00.000Z',
  frame: 'pre_trip',
  headline: 'Noch 11 Tage bis Sommer am See',
  subline: null,
  vacation: null,
  nextVacation: null,
  vacationTile: {
    id: 'v1',
    titel: 'Sommer am See',
    startdatum: '2027-07-01',
    enddatum: '2027-07-14',
    href: '/urlaube/v1',
    campingplatzName: 'Campingplatz Seeblick',
    extraCampingCount: 1,
    coverFotoId: 'foto',
    coverGooglePhotoName: null,
    countdownDays: 11,
    countdownKind: 'until_start',
  },
  packing: {
    vacationId: 'v1',
    href: '/packliste?vacation=v1',
    percent: 29,
    packed: 12,
    total: 41,
    openCount: 29,
    complete: false,
    weightTone: 'low',
    weightReserveKg: 17,
  },
  travelNav: {
    label: 'Zuhause → Campingplatz Seeblick',
    segment: { from: { label: 'Zuhause', lat: 51, lng: 9 }, to: { label: 'Campingplatz Seeblick', lat: 47, lng: 9 } },
    waypoints: [],
  },
  primaryAction: { label: 'Packliste', href: '/packliste', reason: '' },
  items: [
    eintrag('a', 'wartung_sicherheit', 'Gasprüfung', 'seit 3 Tagen überfällig', { risk: 'Ohne gültige Prüfung nicht losfahren' }),
    eintrag('b', 'restzahlung', 'Restzahlung Campingplatz Seeblick', 'in 4 Tagen fällig'),
    eintrag('c', 'checkliste', 'Checkliste Abfahrt', '3 von 12 erledigt', { snoozeAllowed: false }),
  ],
  snoozedItems: [{ ...eintrag('d', 'wartung', 'Reifendruck prüfen', 'in 9 Tagen fällig'), snoozedUntil: '2027-06-25' }],
  badgeCount: 3,
  snoozedCount: 1,
  quickLinks: [
    { label: 'Wartung', href: '/tools/wartung' },
    { label: 'Checklisten', href: '/tools/checklisten' },
  ],
}

const bild = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png`, fullPage: true })
  }
}

test('Heute: Urlaub und Packliste im Mittelpunkt, darunter die Aufgaben', async ({ page }) => {
  let feed: object = FEED
  await page.route(/\/api\/attention(\?|$)/, (r) => r.fulfill({ json: { success: true, data: feed } }))
  await page.route('**/api/campingplaetze/fotos/*/image**', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#9fc3d0"/><path d="M0 600 300 200 520 450 650 300 800 600z" fill="#5d8a63"/></svg>',
    })
  )

  await page.setViewportSize({ width: 2200, height: 900 })
  await gotoHydrated(page, '/')
  const bereich = (name: string) => page.getByRole('region', { name, exact: true })
  const box = async (name: string) => (await bereich(name).boundingBox())!
  const direkt = page.getByRole('navigation', { name: 'Direkt zu' })
  await expect(bereich('Jetzt wichtig').getByRole('listitem')).toHaveCount(3, { timeout: 60_000 })
  await expect(bereich('Urlaub')).toContainText('Noch 11 Tage bis zum Start')
  await expect(bereich('Packliste')).toContainText('Noch 29 einpacken')
  await expect(bereich('Packliste')).toContainText('Nur noch 17 kg Reserve')
  await expect(bereich('Packliste').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '29')
  await bild(page, 'pc-2200')

  // Mouseover: heller Kreis hebt sich vom Hintergrund ab (#520), Titel ohne Unterstreichung
  const titelLink = bereich('Packliste').locator('[data-kartenlink]')
  await titelLink.hover()
  await expect(bereich('Packliste').locator('circle').first()).toHaveCSS('stroke', 'rgb(255, 255, 255)')
  await expect(bereich('Packliste')).not.toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(titelLink).toHaveCSS('text-decoration-line', 'none')
  await bild(page, 'pc-mouseover')
  await page.mouse.move(0, 0)

  // Zwei gleich große Kacheln über die ganze Rahmenbreite
  expect((await page.locator('[data-page-header] h1').boundingBox())!.x).toBe(312)
  const [urlaub, packliste] = [await box('Urlaub'), await box('Packliste')]
  expect(urlaub.x).toBe(312)
  expect(packliste.x + packliste.width).toBe(312 + 1280)
  expect({ y: packliste.y, w: packliste.width, h: packliste.height }).toEqual({ y: urlaub.y, w: urlaub.width, h: urlaub.height })
  expect((await box('Jetzt wichtig')).y).toBeGreaterThan(urlaub.y + urlaub.height)
  expect((await direkt.boundingBox())!.x).toBe(312 + 1280 - 320)

  // Zurückstellen klappt unter dem Eintrag auf
  const restzahlung = bereich('Jetzt wichtig').getByRole('listitem').filter({ hasText: 'Restzahlung' })
  await restzahlung.getByRole('button', { name: 'Später' }).click()
  await expect(restzahlung.getByRole('button', { name: 'Abbrechen' })).toBeVisible()
  await bild(page, 'pc-spaeter')
  await restzahlung.getByRole('button', { name: 'Abbrechen' }).click()
  await page.getByRole('button', { name: '1 zurückgestellt' }).click()
  await expect(bereich('Zurückgestellt')).toContainText('Reifendruck prüfen')

  for (const width of [1280, 1024, 800]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    // Buttons bleiben innerhalb des Kachelrands
    const status = (await bereich('Packliste').getByRole('link', { name: 'Pack-Status' }).boundingBox())!
    const kachel = await box('Packliste')
    expect(status.x + status.width).toBeLessThanOrEqual(kachel.x + kachel.width - 16)
    await bild(page, `breite-${width}`)
  }

  // Smartphone: Urlaub, Packliste, Aufgaben, Direktlinks untereinander.
  // Die Seitenleiste fährt beim Verkleinern animiert ein – erst messen, wenn die volle Breite frei ist
  const volleBreite = (width: number) => expect.poll(async () => (await box('Urlaub')).width).toBe(width - 32)
  await page.setViewportSize({ width: 390, height: 844 })
  await volleBreite(390)
  const reihenfolge = [
    (await box('Urlaub')).y,
    (await box('Packliste')).y,
    (await box('Jetzt wichtig')).y,
    (await direkt.boundingBox())!.y,
  ]
  expect([...reihenfolge].sort((a, b) => a - b)).toEqual(reihenfolge)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  // Kompakte Kacheln: Auch bei wenig Höhe (Browserleisten) ist der erste Eintrag ohne Scrollen zu sehen
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 640 })
    await volleBreite(width)
    await page.evaluate(() => window.scrollTo(0, 0))
    expect((await box('Urlaub')).height).toBeLessThanOrEqual(180)
    expect((await box('Packliste')).height).toBeLessThanOrEqual(180)
    await expect(bereich('Jetzt wichtig').getByRole('listitem').first().getByText('Gasprüfung')).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (process.env.E2E_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/mobil-${width}.png` })
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await bild(page, 'mobil')

  // Unterwegs, ohne Foto, alles gepackt, überladen
  await page.setViewportSize({ width: 1700, height: 900 })
  feed = {
    ...FEED,
    vacationTile: { ...FEED.vacationTile, coverFotoId: null, countdownKind: 'remaining', countdownDays: 3 },
    packing: { ...FEED.packing, packed: 41, percent: 100, openCount: 0, complete: true, weightTone: 'over', weightReserveKg: -12 },
  }
  await page.reload()
  await expect(bereich('Urlaub')).toContainText('Aktueller Urlaub')
  await expect(bereich('Packliste')).toContainText('Alles gepackt')
  await expect(bereich('Packliste')).toContainText('12 kg überladen')
  if (process.env.E2E_SCREENSHOT_DIR) await page.evaluate(() => document.documentElement.classList.add('dark'))
  await bild(page, 'unterwegs-dunkel')
  await page.setViewportSize({ width: 390, height: 844 })
  await bild(page, 'mobil-unterwegs')

  // Packliste noch leer: leerer Kreis mit Hinweis statt freier Fläche (#520)
  feed = { ...FEED, packing: { ...FEED.packing, packed: 0, total: 0, percent: 0, openCount: 0, weightTone: null, weightReserveKg: null } }
  await page.reload()
  await expect(bereich('Packliste')).toContainText('Noch nicht angelegt')
  await expect(bereich('Packliste').locator('circle')).toHaveCount(1)
  await expect(bereich('Packliste').getByRole('progressbar')).toHaveCount(0)
  expect((await box('Packliste')).height).toBeLessThanOrEqual(180)
  await bild(page, 'mobil-packliste-leer')
  await page.setViewportSize({ width: 1700, height: 900 })
  await bild(page, 'packliste-leer')
  await page.setViewportSize({ width: 800, height: 900 })
  await bild(page, 'packliste-leer-800')
  await page.setViewportSize({ width: 390, height: 844 })

  // Kein Urlaub geplant, nichts zu tun
  feed = { ...FEED, vacationTile: null, packing: null, travelNav: null, items: [], snoozedItems: [], snoozedCount: 0, badgeCount: 0 }
  await page.reload()
  await expect(page.getByText('Alles aktuell')).toBeVisible()
  await expect(bereich('Urlaub').getByRole('link', { name: 'Urlaub anlegen' })).toBeVisible()
  await bild(page, 'mobil-leer')
  await page.setViewportSize({ width: 1700, height: 900 })
  await bild(page, 'leer')
})
