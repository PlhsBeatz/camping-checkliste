import { expect, test, type Page } from '@playwright/test'
import { apiJson, unique } from './helpers'

/** Beim Laden stehen Navigation, Titel und Skeleton – nie eine Leer-Meldung (#516). */
test.use({ serviceWorkers: 'block' })

const SEITEN: { url: string; api: RegExp; titel: string; leer: RegExp }[] = [
  { url: '/packliste', api: /\/api\/vacations(\?|$)/, titel: 'Packliste', leer: /Keine Urlaube vorhanden/ },
  { url: '/pack-status', api: /\/api\/vacations(\?|$)/, titel: 'Pack-Status', leer: /Urlaub ausgewählt|kein Urlaub/i },
  { url: '/tools/vorschlaege', api: /\/api\/suggestions(\?|$)/, titel: 'Vorschläge', leer: /Alles in Ordnung/ },
  { url: '/tools/checklisten', api: /\/api\/checklisten(\?|$)/, titel: 'Checklisten', leer: /Noch keine Checklisten/ },
  { url: '/einstellungen/kategorien', api: /\/api\/main-categories/, titel: 'Kategorien', leer: /Noch keine|Keine Kategorien/ },
  { url: '/einstellungen/tags', api: /\/api\/tag-kategorien/, titel: 'Tags', leer: /Noch keine|Keine Label/ },
  { url: '/einstellungen/mitreisende', api: /\/api\/mitreisende\?includeGroups/, titel: 'Personen', leer: /Noch keine Personen/ },
  { url: '/einstellungen/transportmittel', api: /\/api\/transport-vehicles/, titel: 'Fahrzeuge & Co.', leer: /Noch keine Fahrzeuge/ },
]

const bild = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png` })
}

/** Antwort zurückhalten, bis `weiter()` aufgerufen wird; `angefragt` erfüllt sich beim ersten Abruf */
async function anhalten(page: Page, api: RegExp) {
  let weiter = () => {}
  let melden = () => {}
  const frei = new Promise<void>((r) => (weiter = r))
  const angefragt = new Promise<void>((r) => (melden = r))
  await page.route(api, async (route) => {
    melden()
    await frei
    await route.continue().catch(() => {})
  })
  return { weiter: () => weiter(), angefragt }
}

for (const { url, api, titel, leer } of SEITEN) {
  test(`${titel}: Skeleton statt Leer-Meldung`, async ({ page }) => {
    const { weiter, angefragt } = await anhalten(page, api)
    await page.goto(url)
    // Erst prüfen, wenn die Seite selbst lädt, nicht nur der erste HTML-Stand
    await angefragt
    const laedt = page.getByRole('status', { name: /geladen/i })
    await expect(laedt.first()).toBeVisible()
    await expect(page.locator('[data-page-header] h1')).toHaveText(titel)
    await expect(page.getByText(leer)).toHaveCount(0)
    await bild(page, url.slice(1).replace(/\//g, '-'))
    weiter()
    await expect(laedt).toHaveCount(0, { timeout: 30_000 })
  })
}

test('Packliste: Skeleton, bis die Einträge da sind, dann erst der Leerzustand', async ({ page, request }) => {
  const titel = unique('Ladetest')
  const vacationId = (
    await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
      titel,
      startdatum: '2027-07-01',
      enddatum: '2027-07-08',
    })
  ).data.id
  const { weiter, angefragt } = await anhalten(page, /\/api\/packing-items\?/)
  await page.goto(`/packliste?vacation=${vacationId}`)
  await angefragt
  await expect(page.getByRole('heading', { name: titel })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Packliste wird geladen' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Automatisch zusammenstellen' })).toHaveCount(0)
  for (const [width, name] of [[1700, 'packliste-pc'], [390, 'packliste-mobil']] as const) {
    await page.setViewportSize({ width, height: 844 })
    if (process.env.E2E_SCREENSHOT_DIR) await page.waitForTimeout(500)
    await bild(page, name)
  }
  weiter()
  await expect(page.getByRole('button', { name: 'Automatisch zusammenstellen' })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Packliste wird geladen' })).toHaveCount(0)
})

test('Abruf scheitert ohne Verbindung: kein Skeleton ohne Ende', async ({ page, context }) => {
  let abbrechen = () => {}
  const frei = new Promise<void>((r) => (abbrechen = r))
  await page.route(/\/api\/transport-vehicles/, async (route) => {
    await frei
    await route.abort('internetdisconnected').catch(() => {})
  })
  await page.goto('/einstellungen/transportmittel')
  // Rechte sind geprüft, sobald die Karte steht – vorher ginge auch die Anmeldung mit offline.
  // Auf ihre Beschreibung warten: Den Titel trägt auch der Seitenkopf, der schon vorher da ist.
  await expect(page.getByText('Auto, Wohnwagen, Dachbox und alles andere, worin ihr etwas mitnehmt. Damit rechnet die App die Gewichte aus.')).toBeVisible()
  await context.setOffline(true)
  abbrechen()
  await expect(page.getByText(/Noch keine Fahrzeuge/)).toBeVisible()
  await expect(page.getByRole('status', { name: /geladen/i })).toHaveCount(0)
})

test('Erstes HTML enthält Titel und Skeleton', async ({ request }) => {
  for (const [url, titel] of [
    ['/', 'Heute'],
    ['/campingplaetze', 'Campingplätze'],
    ['/ausruestung', 'Ausrüstung'],
    ['/einstellungen/kategorien', 'Kategorien'],
  ] as const) {
    const html = await (await request.get(url)).text()
    expect(html, url).toMatch(new RegExp(`<h1[^>]*>${titel}</h1>`))
    expect(html, url).toContain('aria-busy="true"')
  }
})
