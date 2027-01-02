import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

// Im gebauten Worker liefe der Fotoabruf sonst am nachgestellten Google vorbei
test.use({ serviceWorkers: 'block' })

/** Campingplatz-Dialog: Anlegen über die Google-Suche, Vergleich gefundener Werte, Fotos erst mit dem Speichern */

const PHONE = { width: 390, height: 844 }
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)
const datei = (name: string) => ({ name, mimeType: 'image/png', buffer: PIXEL })

async function bild(page: Page, name: string) {
  if (!process.env.E2E_SCREENSHOT_DIR) return
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png` })
}

async function dunkel(page: Page) {
  await page.evaluate(() => {
    document.documentElement.classList.remove('light')
    document.documentElement.classList.add('dark')
  })
}

/** Kein echter Google-Aufruf. Ohne Schlüssel (CI) gilt das Modul Google-Dienste als aus – hier einschalten. */
async function mitGoogle(page: Page, suche: { name: string } | null) {
  await page.route('https://maps.googleapis.com/**', (r) => r.abort())
  await page.route('**/api/auth/me', async (r) => {
    const antwort = await r.fetch()
    const json = (await antwort.json()) as { user: { module: string[] } }
    json.user.module = [...new Set([...json.user.module, 'google_dienste'])]
    await r.fulfill({ response: antwort, json })
  })
  await page.route('**/api/campingplaetze/research-preview**', (r) => r.fulfill({ status: 503, body: '' }))
  await page.route('**/api/google-place-photos?**', (r) =>
    r.fulfill({
      json: {
        success: true,
        data: { photos: [1, 2, 3].map((n) => ({ name: `places/x/photos/${n}`, authorAttributions: [`Urheber ${n}`] })) },
      },
    })
  )
  await page.route('**/api/places-photo?**', (r) => r.fulfill({ contentType: 'image/png', body: PIXEL }))
  if (!suche) return
  await page.addInitScript(({ name }) => {
    const platz = {
      id: 'e2e-platz',
      displayName: { text: name },
      formattedAddress: 'Uferweg 2, 78462 Seeort, Deutschland',
      location: { lat: 47.7, lng: 9.2 },
      addressComponents: [
        { longText: 'Seeort', types: ['locality'] },
        { longText: 'Baden-Württemberg', types: ['administrative_area_level_1'] },
        { longText: 'Deutschland', types: ['country'] },
      ],
      websiteURI: 'https://seeblick.example/',
      nationalPhoneNumber: '07531 22',
      photos: [],
      fetchFields: async () => {},
    }
    const AutocompleteSuggestion = {
      fetchAutocompleteSuggestions: async () => ({
        suggestions: [
          {
            placePrediction: {
              mainText: { text: name },
              secondaryText: { text: 'Uferweg 2, Seeort' },
              toPlace: async () => platz,
            },
          },
        ],
      }),
    }
    Object.assign(window, {
      google: { maps: { importLibrary: async () => ({ AutocompleteSuggestion, AutocompleteSessionToken: class {} }) } },
    })
  }, suche)
}

type Platz = {
  id: string
  name: string
  telefon: string | null
}
type Foto = { id: string; is_cover: boolean }

const holePlatz = async (request: APIRequestContext, id: string) => {
  const res = await request.get(`/api/campingplaetze/${id}`)
  return ((await res.json()) as { data: { campingplatz: Platz; fotos: Foto[] } }).data
}

async function legePlatzAn(request: APIRequestContext, extra: Record<string, unknown> = {}) {
  const name = unique('Seecamping')
  const { data } = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
    name,
    land: 'DE',
    ort: 'Seeort',
    adresse: 'Uferweg 1, 78462 Seeort',
    platz_typ: 'Urlaubsplatz',
    telefon: '07531 11',
    ...extra,
  })
  return { id: data.id, name }
}

async function oeffneNeu(page: Page) {
  await gotoHydrated(page, '/campingplaetze')
  await page.getByRole('button', { name: 'Campingplatz hinzufügen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Neuer Campingplatz' })
  await expect(dialog).toBeVisible()
  return dialog
}

async function oeffnePlatz(page: Page, id: string) {
  await gotoHydrated(page, `/campingplaetze/${id}?bearbeiten=1`)
  const dialog = page.getByRole('dialog', { name: 'Campingplatz bearbeiten' })
  await expect(dialog.getByRole('button', { name: 'Daten prüfen' })).toBeVisible({ timeout: 60_000 })
  return dialog
}

const scrollstand = (page: Page) =>
  page.evaluate(() => Math.max(...[...document.querySelectorAll('[role=dialog] .overflow-y-auto')].map((e) => e.scrollTop)))

test('Anlegen am Smartphone: Suche, dann mit „Weiter“ bis zum letzten Schritt', async ({ page }) => {
  await page.setViewportSize(PHONE)
  const name = unique('Seeblick')
  await mitGoogle(page, { name })
  const dialog = await oeffneNeu(page)
  const weiter = dialog.getByRole('button', { name: /^Weiter zu/ })
  await weiter.click()
  await expect(dialog.getByRole('alert')).toHaveText('Zuerst einen Platz auswählen oder von Hand eintragen.')
  await expect(dialog.getByLabel('In Google Maps suchen')).toBeFocused()
  await dialog.getByLabel('In Google Maps suchen').fill('Seeb')
  await expect(dialog.getByRole('button', { name: new RegExp(name) })).toBeVisible()
  await bild(page, 'cp-neu-suche-phone')
  await dialog.getByRole('button', { name: new RegExp(name) }).click()
  await expect(dialog.getByLabel('Ort *')).toHaveValue('Seeort')
  await expect(dialog.getByLabel('Telefon')).toHaveValue('07531 22')
  await bild(page, 'cp-neu-platz-phone')

  // Jeder Schritt beginnt oben, auch wenn der vorige nach unten gescrollt war
  for (const [titel, feld, datei] of [
    ['Bewertung', 'Lieblingsplatz', 'bewertung'],
    ['Fotos und Video', 'Foto hinzufügen', 'fotos'],
    ['Platzplan', 'Link zum Platzplan', 'plan'],
  ] as const) {
    await page.evaluate(() =>
      document.querySelectorAll('[role=dialog] .overflow-y-auto').forEach((e) => e.scrollTo({ top: 9999 }))
    )
    await expect(dialog.getByRole('button', { name: 'Campingplatz anlegen' })).toHaveCount(0)
    await dialog.getByRole('button', { name: `Weiter zu ${titel}` }).click()
    await expect(dialog.getByText(feld, { exact: true })).toBeInViewport()
    expect(await scrollstand(page)).toBe(0)
    await bild(page, `cp-neu-${datei}-phone`)
  }
  await expect(weiter).toHaveCount(0)
  await expect(dialog.getByLabel('Link je Platznummer')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Link je Platznummer hinterlegen' }).click()
  await expect(dialog.getByLabel('Link je Platznummer')).toBeVisible()

  const antwort = page.waitForResponse((r) => r.url().endsWith('/api/campingplaetze') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Campingplatz anlegen' }).click()
  const { data } = (await (await antwort).json()) as { data: Platz }
  await expect(dialog).toBeHidden()
  expect((await holePlatz(page.request, data.id)).campingplatz).toMatchObject({
    name,
    ort: 'Seeort',
    google_place_id: 'e2e-platz',
    aufwunschliste: true,
    top_favorit: false,
  })
  await expect(page.getByText(name).first()).toBeVisible()
})

test('Anlegen am PC: Bewertung kompakt, Google-Fotos antippen und Bilder dazu', async ({ page }) => {
  const name = unique('Seeblick')
  await mitGoogle(page, { name })
  const dialog = await oeffneNeu(page)
  await dialog.getByLabel('In Google Maps suchen').fill('Seeb')
  await dialog.getByRole('button', { name: new RegExp(name) }).click()
  await expect(dialog.getByText('3 Fotos von Google verfügbar')).toBeVisible()
  await bild(page, 'cp-neu-platz-pc')
  await dialog.getByRole('button', { name: 'Weiter zu Bewertung' }).click()

  const hoehen = await Promise.all(
    [dialog.getByRole('group', { name: 'Merkliste' }), dialog.getByRole('radiogroup', { name: 'Platz-Typ' })].map(
      async (feld) => (await feld.boundingBox())!
    )
  )
  expect(hoehen[0]!.height).toBeCloseTo(hoehen[1]!.height, 0)
  expect(hoehen[0]!.y).toBeCloseTo(hoehen[1]!.y, 0)
  expect(hoehen[0]!.height).toBeLessThan(180)
  await dialog.getByRole('switch', { name: 'Lieblingsplatz' }).click()
  await dialog.getByRole('radio', { name: 'Durchreise' }).click()
  await dialog.getByLabel('Vorteil 1', { exact: true }).fill('Ruhige Lage')
  await bild(page, 'cp-neu-bewertung-pc')

  const kacheln = dialog.getByRole('group', { name: /^Foto \d/ })
  await dialog.getByRole('button', { name: 'Weiter zu Fotos und Video' }).click()
  await dialog.getByRole('button', { name: 'Google-Foto 2' }).click()
  await expect(dialog.getByRole('button', { name: 'Google-Foto 2' })).toHaveAttribute('aria-pressed', 'true')
  await dialog.locator('[data-foto-auswahl]').setInputFiles([datei('a.png'), datei('b.png')])
  await expect(kacheln).toHaveCount(3)
  await dialog.getByRole('button', { name: 'Als Titelbild' }).first().click()
  // Ein zweiter Tipp nimmt das Google-Foto wieder heraus
  await dialog.getByRole('button', { name: 'Google-Foto 2' }).click()
  await expect(kacheln).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(kacheln).toHaveCount(3)
  await dialog.getByRole('button', { name: 'Foto hinzufügen' }).click()
  await expect(page.getByRole('menuitem', { name: 'Bilder auswählen' })).toBeVisible()
  await bild(page, 'cp-neu-fotos-pc')
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'Google-Foto 2' }).click()

  await dialog.getByRole('button', { name: 'Weiter zu Platzplan' }).click()
  await bild(page, 'cp-neu-plan-pc')
  const antwort = page.waitForResponse((r) => r.url().endsWith('/api/campingplaetze') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Campingplatz anlegen' }).click()
  const { data } = (await (await antwort).json()) as { data: Platz }
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  const { campingplatz, fotos } = await holePlatz(page.request, data.id)
  expect(campingplatz).toMatchObject({ top_favorit: true, platz_typ: 'Durchreise', pros: ['Ruhige Lage'] })
  expect(fotos.map((f) => !!f.is_cover)).toEqual([true, false])
})

test('Bearbeiten: gefundene Werte stehen zur Wahl, Fotos ändern sich erst mit dem Speichern', async ({ page }) => {
  const { id, name } = await legePlatzAn(page.request, { platzplan_url_vorlage: 'https://x.example/?p={platznummer}' })
  for (const n of ['a.png', 'b.png']) {
    const res = await page.request.post(`/api/campingplaetze/${id}/fotos`, { multipart: { file: datei(n) } })
    expect(res.ok()).toBe(true)
  }
  await mitGoogle(page, null)
  await page.route(`**/api/campingplaetze/${id}/check-updates`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          suggestionId: null,
          changes: [
            { field: 'telefon', label: 'Telefon', previous: '07531 11', proposed: '07531 22' },
            { field: 'oeffnungszeiten', label: 'Öffnungszeiten', previous: '', proposed: 'Montag bis Sonntag 8:00–20:00' },
          ],
        },
      },
    })
  )
  const dialog = await oeffnePlatz(page, id)
  await bild(page, 'cp-edit-pc')
  await dialog.getByRole('button', { name: 'Daten prüfen' }).click()
  await expect(dialog.getByText('2 neue Werte werden beim Speichern übernommen.')).toBeVisible()
  await dialog.getByRole('radiogroup', { name: 'Telefon' }).getByRole('radio', { name: /Bisher/ }).click()
  await expect(dialog.getByText('1 neuer Wert wird beim Speichern übernommen.')).toBeVisible()
  await bild(page, 'cp-edit-vergleich-pc')
  await dunkel(page)
  await bild(page, 'cp-edit-vergleich-pc-dunkel')

  await dialog.getByRole('button', { name: /^Platzplan/ }).click()
  await expect(dialog.getByLabel('Link je Platznummer')).toBeVisible()
  await dialog.getByRole('button', { name: /^Fotos und Video/ }).click()
  const kacheln = dialog.getByRole('group', { name: /^Foto \d/ })
  await expect(kacheln).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Foto 1 entfernen' }).click()
  await expect(kacheln).toHaveCount(1)
  await bild(page, 'cp-edit-fotos-pc-dunkel')
  expect((await holePlatz(page.request, id)).fotos).toHaveLength(2)

  // Schließen fragt nach, wenn etwas geändert ist
  await dialog.getByRole('button', { name: 'Abbrechen' }).click()
  const frage = page.getByRole('dialog', { name: 'Änderungen verwerfen?' })
  await frage.getByRole('button', { name: 'Weiter bearbeiten' }).click()
  await expect(frage).toBeHidden()
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  const stand = await holePlatz(page.request, id)
  expect(stand.campingplatz).toMatchObject({
    name,
    telefon: '07531 11',
    oeffnungszeiten: 'Montag bis Sonntag 8:00–20:00',
  })
  expect(stand.fotos.map((f) => !!f.is_cover)).toEqual([true])
})

test('Anderer Google-Eintrag überschreibt nichts, Lieblingsplatz und Ausblenden sind unabhängig', async ({ page }) => {
  await page.setViewportSize(PHONE)
  const { id, name } = await legePlatzAn(page.request, { aufwunschliste: false, top_favorit: true })
  await mitGoogle(page, { name: 'Anderer Name' })
  const dialog = await oeffnePlatz(page, id)
  await expect(dialog.getByRole('button', { name: /^Bewertung/ }).first()).toContainText('Lieblingsplatz, Ausgeblendet')
  await bild(page, 'cp-edit-uebersicht-phone')
  await dialog.getByRole('button', { name: /^Platz(?!plan)/ }).click()
  await dialog.getByRole('button', { name: 'Anderen Eintrag suchen' }).click()
  await dialog.getByLabel('In Google Maps suchen').fill('Ander')
  await dialog.getByRole('button', { name: /Anderer Name/ }).click()
  await expect(dialog.getByText('5 Abweichungen gefunden')).toBeVisible()
  expect(await scrollstand(page)).toBe(0)
  await bild(page, 'cp-edit-vergleich-phone')
  await dialog.getByRole('radiogroup', { name: 'Name' }).getByRole('radio', { name: /Bisher/ }).click()

  await dialog.getByRole('navigation', { name: 'Bereiche' }).getByRole('button', { name: 'Bewertung' }).click()
  const liebling = dialog.getByRole('switch', { name: 'Lieblingsplatz' })
  await expect(liebling).toBeChecked()
  await expect(dialog.getByRole('switch', { name: 'Aus der Merkliste ausblenden' })).toBeChecked()
  await bild(page, 'cp-edit-bewertung-phone')
  await liebling.click()
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  expect((await holePlatz(page.request, id)).campingplatz).toMatchObject({
    name,
    adresse: 'Uferweg 2, 78462 Seeort',
    google_place_id: 'e2e-platz',
    aufwunschliste: false,
    top_favorit: false,
  })
})

test('Ausgeblendete Plätze fehlen in der Merkliste und kommen über den Filter zurück', async ({ page }) => {
  const { name } = await legePlatzAn(page.request, { aufwunschliste: false, top_favorit: true })
  const sichtbar = await legePlatzAn(page.request)
  await gotoHydrated(page, '/campingplaetze')
  await expect(page.getByText(sichtbar.name)).toBeVisible()
  await expect(page.getByText(name)).toHaveCount(0)
  await page.getByRole('button', { name: 'Filter, Sortierung und Kriterien ein- oder ausblenden' }).click()
  const filter = page.getByRole('combobox', { name: 'Merkliste' })
  await filter.click()
  await page.getByRole('option', { name: 'Ausgeblendete' }).click()
  await expect(page.getByText(sichtbar.name)).toHaveCount(0)
  const zeile = page.getByRole('button').filter({ hasText: name })
  await expect(zeile).toContainText('Ausgeblendet')
  await expect(zeile.getByLabel('Lieblingsplatz')).toBeVisible()
  await bild(page, 'cp-liste-ausgeblendet-pc')
  await filter.click()
  await page.getByRole('option', { name: 'Alle', exact: true }).click()
  await expect(page.getByText(sichtbar.name)).toBeVisible()
  await expect(page.getByText(name)).toBeVisible()
})

test('Zurück-Taste am Smartphone fragt vor dem Verwerfen nach', async ({ page }) => {
  await page.setViewportSize(PHONE)
  const { id } = await legePlatzAn(page.request)
  await gotoHydrated(page, `/campingplaetze/${id}`)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  const dialog = page.getByRole('dialog', { name: 'Campingplatz bearbeiten' })
  await dialog.getByRole('button', { name: /^Platz(?!plan)/ }).click()
  await dialog.getByLabel('Telefon').fill('123')
  await page.goBack()
  await expect(dialog.getByRole('button', { name: 'Daten prüfen' })).toBeVisible()
  await page.goBack()
  const frage = page.getByRole('dialog', { name: 'Änderungen verwerfen?' })
  await expect(frage).toBeVisible()
  await bild(page, 'cp-verwerfen-phone')
  await page.goBack()
  await expect(frage).toBeHidden()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Schließen' }).click()
  await frage.getByRole('button', { name: 'Verwerfen' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/campingplaetze/${id}$`))
  expect((await holePlatz(page.request, id)).campingplatz.telefon).toBe('07531 11')
})

test('Google nicht erreichbar: von Hand eintragen, Link einlesen, defekte Fotos erklären (#472)', async ({ page }) => {
  await mitGoogle(page, null)
  await page.route('**/api/google-place-from-link', (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          resolve: { address: 'Seeweg 1', lat: 47, lng: 11, ort: 'Seeort', bundesland: null, land: 'DE', placeName: 'Seeblick' },
          photos: [{ name: 'places/x/photos/gut' }, { name: 'places/x/photos/defekt' }],
        },
      },
    })
  )
  await page.route('**/api/places-photo?**', (r) =>
    r.request().url().includes('defekt')
      ? r.fulfill({ status: 502, json: { success: false, code: 'upstream', error: 'Google Places Foto: 403' } })
      : r.fulfill({ contentType: 'image/png', body: PIXEL })
  )
  const dialog = await oeffneNeu(page)
  await expect(dialog.getByText('Google Maps ist gerade nicht erreichbar')).toBeVisible({ timeout: 30_000 })
  await bild(page, 'cp-neu-ohne-google-pc')
  await dialog.getByLabel('Name *').fill('Von Hand')
  await dialog.getByRole('button', { name: /^Weiter zu/ }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Bitte einen Ort eintragen.')
  await expect(dialog.getByLabel('Ort *')).toBeFocused()

  await dialog.getByRole('button', { name: 'Link einfügen' }).click()
  await dialog.getByLabel('Link aus Google Maps').fill('https://maps.app.goo.gl/test')
  await dialog.getByLabel('Link aus Google Maps').press('Enter')
  await expect(dialog.getByLabel('Name *')).toHaveValue('Seeblick')
  await dialog.getByRole('button', { name: /^Fotos und Video/ }).click()
  await expect(dialog.getByText('Google liefert gerade nicht alle Bilder.', { exact: false })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Google-Foto 1' })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Google-Foto 2' })).toBeDisabled()
})
