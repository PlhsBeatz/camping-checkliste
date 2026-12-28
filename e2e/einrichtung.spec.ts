import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { setzeBetreiber, unique } from './helpers'

// Sonst beantwortet im gebauten Worker der Service Worker die Anfragen, die page.route abfangen soll
test.use({ serviceWorkers: 'block' })

/**
 * Einrichtungsassistent (#256, docs/konzept-onboarding.md): Der eingeladene Inhaber eines neuen Teams richtet
 * es in vier Schritten ein, holt die Extras nach und endet mit einer gefüllten Packliste.
 */
test.describe.configure({ timeout: 240_000 })
test.beforeAll(() => setzeBetreiber(1))
// Übrige Specs sehen den Admin wieder ohne Betriebsbereich
test.afterAll(() => setzeBetreiber(0))

async function neuesTeam(request: APIRequestContext, browser: Browser, baseURL: string | undefined, name: string) {
  const res = await request.post('/api/betrieb/mandanten', { data: { name: unique('Einrichtung') } })
  expect(res.status(), await res.text()).toBe(201)
  const team = ((await res.json()) as { data: { id: string } }).data
  // Google gibt es in der CI nicht, lokal vielleicht schon: für gleiche Schritte sperren
  const sperre = await request.put(`/api/betrieb/mandanten/${team.id}/module`, {
    data: { module: [{ modul: 'google_dienste', gesperrt: true }] },
  })
  expect(sperre.status(), await sperre.text()).toBe(200)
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
    // Weg zurück in derselben Sitzung, auch nach erneutem Aufschieben
    await page.getByRole('link', { name: /Einrichtung fortsetzen/ }).click()
    await frage(page, 'Womit fahrt ihr?')
    await page.getByRole('button', { name: 'Später weitermachen' }).click()
    await expect(page.getByRole('link', { name: /Einrichtung fortsetzen/ })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText(/Punkte? offen/)).toHaveCount(0)
    await ohneVerstoesse(page, 'Heute, Einrichtung offen')
    if (process.env.E2E_SCREENSHOT_DIR) {
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/fortsetzen-pc.png` })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/fortsetzen-handy.png`, fullPage: true })
      await page.setViewportSize({ width: 1280, height: 900 })
    }
    await page.getByRole('link', { name: /Einrichtung fortsetzen/ }).click()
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

    // Extras: ohne Google drei statt vier
    await page.getByRole('button', { name: 'Weiter mit den Extras' }).click()
    await frage(page, 'Was soll CampCheck noch können?')
    await expect(page.getByText('Extra 1 von 3')).toBeVisible()
    await expect(page.getByRole('switch', { name: 'Checklisten' })).toBeChecked()
    await expect(page.getByRole('switch', { name: 'Google-Dienste' })).toHaveCount(0)
    await expect(page.getByText(/nicht freigegeben/)).toBeVisible()
    await page.getByRole('switch', { name: 'Wartung' }).click()
    await ohneVerstoesse(page, 'Funktionen')
    await weiter(page)

    await frage(page, 'Wer packt mit?')
    await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled()
    await page.getByRole('button', { name: 'Mia einladen' }).click()
    await expect(page.getByLabel('Einladungslink für Mia')).toHaveValue(/\/einladung\//)
    await ohneVerstoesse(page, 'Mitpacker')
    await weiter(page)

    await frage(page, 'Wohin geht es zuerst?')
    await page.getByRole('button', { name: 'Überspringen' }).click()
    await frage(page, 'Euer Platz steht')
    await expect(page.getByText('Später möglich')).toHaveCount(1)
    await ohneVerstoesse(page, 'Abschluss')
    await page.getByRole('button', { name: 'Zur App' }).click()

    // „Heute“ erinnert an das Übersprungene und führt direkt dorthin
    await expect(page.getByRole('heading', { name: 'Noch ein Punkt offen' })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole('link', { name: /Einrichtung fortsetzen/ })).toHaveCount(0)
    await ohneVerstoesse(page, 'Heute')
    await page.getByRole('link', { name: /Ersten Urlaub anlegen/ }).click()
    await frage(page, 'Wohin geht es zuerst?')
    await page.getByLabel('Name des Urlaubs').fill('Sommer am See')
    await page.getByRole('button', { name: 'Zeitraum wählen' }).click()
    const tage = page.locator('button[name="day"]:not(.day-outside)')
    await tage.filter({ hasText: /^10$/ }).last().click()
    await tage.filter({ hasText: /^17$/ }).last().click()
    await page.getByRole('button', { name: 'OK' }).click()
    await expect(page.getByRole('button', { name: /7 Nächte/ })).toBeVisible()
    // Der Kalender blendet noch aus – axe würde ihn halb durchsichtig prüfen
    await expect(tage).toHaveCount(0)
    await ohneVerstoesse(page, 'Urlaub')
    await page.getByRole('button', { name: 'Urlaub anlegen' }).click()
    await frage(page, 'Euer Platz steht')
    await expect(page.getByText(`Sommer am See, ${ausruestung.length} Einträge auf der Packliste`)).toBeVisible()

    const urlaube = await lese<Array<{ id: string; titel: string }>>('/api/vacations')
    expect(urlaube.map((u) => u.titel)).toEqual(['Sommer am See'])
    const id = urlaube[0]!.id
    expect((await lese<unknown[]>(`/api/packing-items?vacationId=${id}`)).length).toBe(ausruestung.length)
    expect((await lese<Array<{ name: string }>>(`/api/mitreisende?vacationId=${id}`)).map((m) => m.name).sort()).toEqual(['Mia', 'Olga'])
    expect((await lese<{ transportIds: string[] }>(`/api/vacations/transports?vacationId=${id}`)).transportIds).toHaveLength(2)
    await page.getByRole('button', { name: 'Packliste öffnen' }).click()
    await expect(page).toHaveURL(new RegExp(`/packliste\\?vacation=${id}`), { timeout: 60_000 })

    // Alles erledigt: keine Karte mehr
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Sommer am See' }).first()).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText(/Punkte? offen/)).toHaveCount(0)
    // Abgeschlossen: Der Assistent lässt sich nicht erneut öffnen
    await page.goto('/einrichtung')
    await expect(page).toHaveURL((url) => url.pathname === '/', { timeout: 60_000 })
  } finally {
    await kontext.close()
  }
})

test('Zweites Team mit gleichem Fahrzeugnamen am Smartphone, nur Kategorien, Hinweise auf „Heute“', async ({ request, browser, baseURL }) => {
  const { kontext, page } = await neuesTeam(request, browser, baseURL, 'Piet')
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Los geht’s' }).click()
    await page.getByRole('button', { name: /^Zelt/ }).click()
    await weiter(page)
    await frage(page, 'Wer fährt mit?')
    await weiter(page)
    await frage(page, 'Womit fahrt ihr?')
    await page.getByRole('button', { name: /Schätzwerte einsetzen/ }).click()
    await weiter(page)
    await frage(page, 'Was habt ihr dabei?')
    // Nichts ragt seitlich heraus
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Nur Kategorien anlegen' }).click()
    await frage(page, 'Ihr seid startklar')
    await expect(page.getByText('Legt eure Ausrüstung selbst an')).toBeVisible()

    // Allein im Team: niemand zum Einladen, also zwei Extras und die geschätzten Gewichte auf „Heute“
    await page.getByRole('button', { name: 'Direkt zur App' }).click()
    await expect(page.getByRole('heading', { name: 'Noch 3 Punkte offen' })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText('Auto: bisher nur Schätzwerte')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await ohneVerstoesse(page, 'Heute mit Gewichten')
    await page.getByRole('button', { name: 'Ausblenden' }).click()
    await expect(page.getByRole('heading', { name: 'Gewichte noch geschätzt' })).toBeVisible()
    await page.getByRole('button', { name: 'Passt so' }).click()
    await expect(page.getByText(/bisher nur Schätzwerte/)).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Noch kein Urlaub geplant' })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText(/Punkte? offen|bisher nur Schätzwerte/)).toHaveCount(0)

    // Heimatadresse mit nachgestellter Google-Suche: erst zustimmen, dann einen Vorschlag wählen
    let googleAn = false
    let gespeichert: unknown = null
    let kontoAdresse: unknown = { heimat_adresse: null, heimat_lat: null, heimat_lng: null }
    await page.route('**/api/onboarding/extras', async (route) => {
      const res = await route.fetch()
      const json = (await res.json()) as { data: { extras: unknown[]; module: unknown[] } }
      json.data.extras.unshift({ extra: 'heimatadresse', erledigt: gespeichert !== null })
      json.data.module.push({ modul: 'google_dienste', aktiv: googleAn })
      await route.fulfill({ json })
    })
    await page.route('**/api/auth/me', async (route) => {
      const res = await route.fetch()
      const json = (await res.json()) as { user: { module: string[] } }
      if (googleAn) json.user.module.push('google_dienste')
      await route.fulfill({ json })
    })
    await page.route('**/api/module', async (route) => {
      googleAn = (route.request().postDataJSON() as { aktiv: boolean }).aktiv
      await route.fulfill({ json: { success: true, data: [] } })
    })
    await page.route('**/api/profile/home-location', async (route) => {
      if (route.request().method() !== 'PUT') return route.fulfill({ json: { success: true, data: kontoAdresse } })
      gespeichert = route.request().postDataJSON()
      await route.fulfill({ json: { success: true } })
    })
    await page.addInitScript(() => {
      const vorschlag = {
        mainText: { text: 'Seeweg 1' },
        secondaryText: { text: 'Kassel, Deutschland' },
        toPlace: () => ({
          formattedAddress: 'Seeweg 1, 34117 Kassel',
          location: { lat: () => 51.3, lng: () => 9.5 },
          fetchFields: async () => undefined,
        }),
      }
      const places = {
        AutocompleteSessionToken: class {},
        AutocompleteSuggestion: {
          fetchAutocompleteSuggestions: async ({ input }: { input: string }) => ({
            suggestions: input.startsWith('Seeweg') ? [{ placePrediction: vorschlag }] : [],
          }),
        },
      }
      Object.assign(window, { google: { maps: { places, importLibrary: async () => places } } })
    })
    await page.goto('/einrichtung?extra=heimatadresse')
    await frage(page, 'Wo startet ihr?')
    const adressfeld = page.getByLabel('Heimatadresse', { exact: true })
    await expect(adressfeld).toHaveCount(0)
    await page.getByRole('switch', { name: 'Google-Dienste einschalten' }).click()
    await adressfeld.fill('Nirgendwo')
    await expect(page.getByText(/Keine Adresse gefunden/)).toBeVisible()
    await adressfeld.fill('Seeweg')
    const treffer = page.getByRole('option', { name: /Seeweg 1/ })
    await expect(treffer).toBeVisible()
    await ohneVerstoesse(page, 'Adressvorschläge')
    if (process.env.E2E_SCREENSHOT_DIR) {
      for (const farbe of ['light', 'dark'] as const) {
        await page.evaluate((dunkel) => document.documentElement.classList.toggle('dark', dunkel), farbe === 'dark')
        for (const [name, width, height] of [['handy', 390, 844], ['pc', 1440, 900]] as const) {
          await page.setViewportSize({ width, height })
          await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/adresse-${name}-${farbe}.png` })
        }
      }
      await page.evaluate(() => document.documentElement.classList.remove('dark'))
      await page.setViewportSize({ width: 390, height: 844 })
    }
    // Tastatur: Auswahl mit Pfeil und Eingabetaste, Weitertippen verwirft sie wieder
    await adressfeld.press('ArrowDown')
    await adressfeld.press('Enter')
    await expect(adressfeld).toHaveValue('Seeweg 1, 34117 Kassel')
    await adressfeld.press('End')
    await adressfeld.pressSequentially('x')
    await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled()
    await treffer.click()
    await expect(page.getByText('Adresse gefunden')).toBeVisible()
    await ohneVerstoesse(page, 'Heimatadresse')
    await weiter(page)
    await frage(page, 'Was soll CampCheck noch können?')
    expect(gespeichert).toEqual({ heimatAdresse: 'Seeweg 1, 34117 Kassel', lat: 51.3, lng: 9.5 })

    // Adresse schon im Konto, Google in diesem Team noch aus: nur zustimmen, nichts erneut speichern
    googleAn = false
    gespeichert = null
    kontoAdresse = { heimat_adresse: 'Seeweg 1, 34117 Kassel', heimat_lat: 51.3, heimat_lng: 9.5 }
    await page.goto('/einrichtung?extra=weiter')
    await frage(page, 'Wo startet ihr?')
    await page.getByRole('switch', { name: 'Google-Dienste einschalten' }).click()
    await expect(adressfeld).toHaveValue('Seeweg 1, 34117 Kassel')
    await expect(page.getByText('Aus deinem Konto übernommen')).toBeVisible()
    await weiter(page)
    await frage(page, 'Was soll CampCheck noch können?')
    expect(gespeichert).toBeNull()
  } finally {
    await kontext.close()
  }
})
