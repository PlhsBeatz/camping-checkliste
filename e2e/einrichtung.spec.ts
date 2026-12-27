import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { setzeBetreiber, unique } from './helpers'

/**
 * Einrichtungsassistent (#256, docs/konzept-onboarding.md): Der eingeladene Inhaber eines neuen Teams richtet
 * es in vier Schritten ein und hat danach die Grundlage für eine gefüllte Packliste.
 */
test.describe.configure({ timeout: 240_000 })
test.beforeAll(() => setzeBetreiber(1))
// Übrige Specs sehen den Admin wieder ohne Betriebsbereich
test.afterAll(() => setzeBetreiber(0))

async function neuesTeam(request: APIRequestContext, browser: Browser, baseURL: string | undefined, name: string) {
  const res = await request.post('/api/betrieb/mandanten', { data: { name: unique('Einrichtung') } })
  expect(res.status(), await res.text()).toBe(201)
  const team = ((await res.json()) as { data: { id: string } }).data
  const einladung = await request.post(`/api/betrieb/mandanten/${team.id}/inhaber`, { data: { name } })
  expect(einladung.status(), await einladung.text()).toBe(200)
  const link = ((await einladung.json()) as { data: { link: string } }).data.link

  const kontext = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  const page = await kontext.newPage()
  await page.goto(new URL(link).pathname)
  await page.getByLabel('E-Mail').fill(`${unique('inhaber').replace(/\W/g, '').toLowerCase()}@example.test`)
  await page.getByLabel('Passwort', { exact: true }).fill('inhaber-passwort-123')
  await page.getByLabel('Passwort bestätigen').fill('inhaber-passwort-123')
  await page.getByRole('button', { name: 'Konto erstellen und anmelden' }).click()
  await expect(page).toHaveURL(/\/einrichtung/, { timeout: 60_000 })
  return { kontext, page }
}

const frage = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 30_000 })
const weiter = (page: Page) => page.getByRole('button', { name: 'Weiter', exact: true }).click()

async function ohneVerstoesse(page: Page, wo: string) {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' })
  for (const dunkel of [false, true]) {
    await page.evaluate((d) => {
      document.documentElement.classList.toggle('dark', d)
      document.documentElement.classList.toggle('light', !d)
    }, dunkel)
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .exclude('nextjs-portal')
      .analyze()
    const schwer = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(schwer.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${wo}, dunkel: ${dunkel}`).toEqual([])
  }
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
}

test('Neues Team: vier Schritte bis zur Ausrüstung, mit Abbruch und Fortsetzen', async ({ request, browser, baseURL }) => {
  const { kontext, page } = await neuesTeam(request, browser, baseURL, 'Olga')
  try {
    await frage(page, 'Schön, dass ihr da seid')
    await ohneVerstoesse(page, 'Willkommen')
    await page.getByRole('button', { name: 'Los geht’s' }).click()

    await frage(page, 'Womit seid ihr unterwegs?')
    await page.getByRole('button', { name: /^Wohnwagen/ }).click()
    await ohneVerstoesse(page, 'Reiseart')
    await weiter(page)

    await frage(page, 'Wer fährt mit?')
    await expect(page.getByLabel('Name von Person 1')).toHaveValue('Olga')
    await page.getByLabel('So heißt euer Haushalt').fill('Familie Sommer')
    await page.getByRole('button', { name: 'Person hinzufügen' }).click()
    await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled()
    await page.getByLabel('Name von Person 2').fill('Mia')
    await page.getByRole('button', { name: 'Mia ist ein Kind' }).click()
    await ohneVerstoesse(page, 'Personen')
    await weiter(page)

    // Abbrechen und nach neuem Laden an derselben Stelle weitermachen
    await frage(page, 'Womit fahrt ihr?')
    await page.getByRole('button', { name: 'Später weitermachen' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Heute' })).toBeVisible({ timeout: 60_000 })
    await page.goto('/einrichtung')
    await frage(page, 'Womit fahrt ihr?')

    await page.getByRole('button', { name: /Schätzwerte einsetzen/ }).click()
    await expect(page.getByText('500 kg')).toBeVisible()
    await page.getByRole('group', { name: 'Wohnwagen' }).getByLabel(/Leergewicht/).fill('1600')
    await expect(page.getByText('Bitte Gewichte prüfen')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled()
    await page.getByRole('group', { name: 'Wohnwagen' }).getByLabel(/Leergewicht/).fill('1250')
    await expect(page.getByText('250 kg')).toBeVisible()
    await ohneVerstoesse(page, 'Fahrzeuge')
    await weiter(page)

    await frage(page, 'Was habt ihr dabei?')
    // Zurück und wieder vor: Eingaben bleiben, nichts wird doppelt angelegt
    await page.getByRole('button', { name: 'Zurück' }).click()
    await frage(page, 'Womit fahrt ihr?')
    await weiter(page)
    await frage(page, 'Was habt ihr dabei?')
    await page.getByRole('button', { name: /^Grob/ }).click()
    await page.getByRole('button', { name: /^Kleidung/ }).click()
    await expect(page.getByRole('combobox', { name: 'Packort' })).toHaveText('Wohnwagen')
    await ohneVerstoesse(page, 'Ausrüstung')
    await page.getByRole('button', { name: 'Übernehmen', exact: true }).click()

    await frage(page, 'Ihr seid startklar')
    await expect(page.getByText('1 Erwachsener, 1 Kind')).toBeVisible()
    await expect(page.getByText('Auto und Wohnwagen')).toBeVisible()
    await ohneVerstoesse(page, 'Startklar')

    const lese = async <T,>(url: string) => ((await (await page.request.get(url)).json()) as { data: T }).data
    const fahrzeuge = await lese<Array<{ id: string; name: string }>>('/api/transport-vehicles')
    expect(fahrzeuge.map((f) => f.name).sort()).toEqual(['Auto', 'Wohnwagen'])
    const wohnwagen = fahrzeuge.find((f) => f.name === 'Wohnwagen')!.id
    const ausruestung =
      await lese<Array<{ transport_id: string; is_standard: boolean; hauptkategorie_titel: string }>>('/api/equipment-items')
    expect(ausruestung.length).toBeGreaterThan(0)
    expect(ausruestung.every((a) => a.is_standard && a.transport_id === wohnwagen)).toBe(true)
    expect(ausruestung.some((a) => a.hauptkategorie_titel === 'Kleidung')).toBe(false)

    await page.getByRole('button', { name: 'Direkt zur App' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Heute' })).toBeVisible({ timeout: 60_000 })
    // Abgeschlossen: Der Assistent lässt sich nicht erneut öffnen
    await page.goto('/einrichtung')
    await expect(page).toHaveURL((url) => url.pathname === '/', { timeout: 60_000 })
  } finally {
    await kontext.close()
  }
})

test('Zweites Team mit gleichem Fahrzeugnamen am Smartphone, nur Kategorien', async ({ request, browser, baseURL }) => {
  const { kontext, page } = await neuesTeam(request, browser, baseURL, 'Piet')
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Los geht’s' }).click()
    await page.getByRole('button', { name: /^Zelt/ }).click()
    await weiter(page)
    await frage(page, 'Wer fährt mit?')
    await weiter(page)
    await frage(page, 'Womit fahrt ihr?')
    await page.getByLabel(/Gesamtgewicht/).fill('2000')
    await page.getByLabel(/Leergewicht/).fill('1500')
    await weiter(page)
    await frage(page, 'Was habt ihr dabei?')
    // Nichts ragt seitlich heraus
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Nur Kategorien anlegen' }).click()
    await frage(page, 'Ihr seid startklar')
    await expect(page.getByText('Legt eure Ausrüstung selbst an')).toBeVisible()
  } finally {
    await kontext.close()
  }
})
