import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Bearbeiten-Dialoge mit Übersicht und Bereichen (#572) */

const PHONE = { width: 390, height: 844 }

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

async function holeJson<T>(request: APIRequestContext, url: string): Promise<T> {
  const res = await request.get(url)
  expect(res.ok(), url).toBe(true)
  return (await res.json()) as T
}

const tag = (n: number) => new Date(Date.UTC(2028, 6, 1 + n)).toISOString().slice(0, 10)

/** Urlaub ab 01.07.2028; je Station ein Platz mit Beginn und Dauer in Tagen */
async function legeUrlaubAn(request: APIRequestContext, stationen: { ab: number; naechte: number }[]) {
  const titel = unique('Rundreise')
  const plaetze: { id: string; name: string }[] = []
  for (const [i] of stationen.entries()) {
    const name = unique(`Platz ${i + 1}`)
    const platz = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
      name,
      land: 'Deutschland',
      ort: 'Kassel',
      platz_typ: 'Stellplatz',
      lat: 51.3,
      lng: 9.5,
    })
    plaetze.push({ id: platz.data.id, name })
  }
  const letzte = stationen[stationen.length - 1]!
  const { data } = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel,
    startdatum: tag(stationen[0]!.ab),
    enddatum: tag(letzte.ab + letzte.naechte),
    reiseziel_name: 'Hessen',
  })
  await apiJson(request, 'PUT', '/api/vacations/campingplaetze', {
    urlaubId: data.id,
    stays: stationen.map((s, i) => ({
      campingplatzId: plaetze[i]!.id,
      startDatum: tag(s.ab),
      endDatum: tag(s.ab + s.naechte),
    })),
  })
  return { id: data.id, titel, plaetze }
}

async function oeffneUrlaub(page: Page, id: string) {
  await gotoHydrated(page, `/urlaube/${id}`)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('group', { name: 'Nächte je Station' })).toBeVisible({ timeout: 60_000 })
  return dialog
}

type Detail = {
  data: {
    vacation: { titel: string }
    mitreisende: { id: string }[]
    stays: { campingplatz_id: string; platznummer: string | null }[]
  }
}

test('Urlaub am PC: Lücke, Buchung und Mitreisende werden zusammen gespeichert', async ({ page }) => {
  const person = unique('Mitfahrer')
  const gruppe = await apiJson<{ data: { id: string } }>(page.request, 'POST', '/api/mitreisenden-gruppen', {
    name: unique('Haushalt'),
  })
  const { data: mitreisender } = await apiJson<{ data: { id: string } }>(page.request, 'POST', '/api/mitreisende', {
    name: person,
    gruppe_id: gruppe.data.id,
  })
  const { id, titel, plaetze } = await legeUrlaubAn(page.request, [
    { ab: 0, naechte: 1 },
    { ab: 1, naechte: 9 },
    { ab: 11, naechte: 2 },
  ])
  const holen = async () => (await holeJson<Detail>(page.request, `/api/vacations/${id}`)).data
  const vorher = await holen()

  const dialog = await oeffneUrlaub(page, id)
  await expect(dialog.getByText('1 Nacht ohne Platz').first()).toBeVisible()
  await bild(page, 'urlaub-pc')

  await dialog.getByRole('button', { name: new RegExp(`^Station 2: ${plaetze[1]!.name}`) }).click()
  await dialog.getByLabel('Platznummer', { exact: true }).fill('B 17')
  await bild(page, 'urlaub-station-pc')
  await dialog.getByRole('button', { name: /^Mitreisende/ }).click()
  const chip = dialog.getByRole('checkbox', { name: person })
  if (!(await chip.isVisible())) await dialog.getByRole('button', { name: /^Weitere/ }).click()
  await chip.click()
  await bild(page, 'urlaub-mitreisende-pc')
  await dialog.getByRole('button', { name: new RegExp(`^${titel}`) }).click()
  await dialog.locator('#titel').fill(`${titel} neu`)

  // Vor dem Speichern bleibt auf dem Server alles, wie es war
  const zwischen = await holen()
  expect(zwischen.mitreisende).toHaveLength(vorher.mitreisende.length)
  expect(zwischen.stays.map((s) => s.platznummer ?? '')).toEqual(['', '', ''])

  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  const nachher = await holen()
  expect(nachher.vacation.titel).toBe(`${titel} neu`)
  expect(nachher.mitreisende.map((m) => m.id)).toContain(mitreisender.id)
  expect(nachher.stays.map((s) => s.platznummer ?? '')).toEqual(['', 'B 17', ''])
})

test('Fahrzeuge und Sitzplätze: Auswahl bleibt erhalten und wird mit dem Urlaub gespeichert', async ({ page }) => {
  const { data: gruppe } = await apiJson<{ data: { id: string } }>(page.request, 'POST', '/api/mitreisenden-gruppen', {
    name: unique('Haushalt'),
  })
  const person = unique('Fahrer')
  const { data: fahrer } = await apiJson<{ data: { id: string } }>(page.request, 'POST', '/api/mitreisende', {
    name: person,
    gruppe_id: gruppe.id,
  })
  const autos: { id: string; name: string }[] = []
  for (const art of ['Kombi', 'Bus', 'Zweitwagen']) {
    const name = unique(art)
    const { data } = await apiJson<{ data: { id: string } }>(page.request, 'POST', '/api/transport-vehicles', {
      name,
      fahrzeugtyp: 'auto',
      zul_gesamtgewicht: 2000,
      eigengewicht: 1500,
      gruppe_id: gruppe.id,
    })
    autos.push({ id: data.id, name })
  }
  const [kombi, bus, zweit] = autos as [(typeof autos)[0], (typeof autos)[0], (typeof autos)[0]]
  const { id, titel } = await legeUrlaubAn(page.request, [{ ab: 0, naechte: 4 }])
  await apiJson(page.request, 'PUT', '/api/mitreisende', { vacationId: id, mitreisendeIds: [fahrer.id] })
  await apiJson(page.request, 'PUT', '/api/vacations/transports', {
    vacationId: id,
    transportIds: [kombi.id, bus.id],
    sitzTransportByMitreisender: { [fahrer.id]: bus.id },
  })
  type Fahrzeuge = { data: { transportIds: string[]; mitreisendeSitz: Record<string, string | null> } }
  const holen = async () => {
    const { data } = await holeJson<Fahrzeuge>(page.request, `/api/vacations/transports?vacationId=${id}`)
    return { ids: [...data.transportIds].sort(), sitz: data.mitreisendeSitz[fahrer.id] ?? null }
  }

  // Nur den Titel ändern: Fahrzeuge und Sitzplatz bleiben
  let dialog = await oeffneUrlaub(page, id)
  const zeile = () => dialog.getByRole('button', { name: /^Fahrzeuge/ })
  await expect(zeile()).toContainText(kombi.name)
  await expect(zeile()).toContainText(bus.name)
  await dialog.locator('#titel').fill(`${titel} neu`)
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  expect(await holen()).toEqual({ ids: [kombi.id, bus.id].sort(), sitz: bus.id })

  // Fahrzeug tauschen und umsetzen
  dialog = await oeffneUrlaub(page, id)
  await zeile().click()
  await dialog.getByRole('checkbox', { name: new RegExp(zweit.name) }).click()
  await dialog.getByRole('checkbox', { name: new RegExp(bus.name) }).click()
  await dialog.getByRole('combobox', { name: person }).click()
  await page.getByRole('option', { name: new RegExp(kombi.name) }).click()
  await bild(page, 'urlaub-fahrzeuge-pc')
  expect(await holen()).toEqual({ ids: [kombi.id, bus.id].sort(), sitz: bus.id })
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  expect(await holen()).toEqual({ ids: [kombi.id, zweit.id].sort(), sitz: kombi.id })
})

test.describe('Detail-Route gestört', () => {
  // Anfragen über den Service Worker erreicht `page.route` nicht
  test.use({ serviceWorkers: 'block' })

  test('Aus dem Cache geöffneter Urlaub verliert beim Speichern keine Stationen', async ({ page }) => {
    const { id, titel } = await legeUrlaubAn(page.request, [
      { ab: 0, naechte: 3 },
      { ab: 3, naechte: 2 },
    ])
    await gotoHydrated(page, `/urlaube/${id}`)
    // Urlaubsliste in den Offline-Speicher holen, dann antwortet nur noch die Detail-Route nicht
    await gotoHydrated(page, '/urlaube')
    await expect(page.getByText(titel).first()).toBeVisible()
    await gotoHydrated(page, `/urlaube/${id}`)
    await expect(page.getByRole('heading', { name: titel }).first()).toBeVisible()
    await page.route(`**/api/vacations/${id}`, (route) => route.abort())
    await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('#titel')).toHaveValue(titel)
    await dialog.locator('#titel').fill(`${titel} neu`)
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
    await expect(page.getByText('Ohne Verbindung lassen sich hier nur Fahrzeuge', { exact: false })).toBeVisible()
    const { data } = await holeJson<Detail>(page.request, `/api/vacations/${id}`)
    expect(data.stays).toHaveLength(2)
    expect(data.vacation.titel).toBe(titel)
  })
})

test('Neue Station bekommt ihre Buchung gleich beim ersten Speichern', async ({ page }) => {
  const { id, plaetze } = await legeUrlaubAn(page.request, [
    { ab: 0, naechte: 3 },
    { ab: 3, naechte: 2 },
  ])
  const dialog = await oeffneUrlaub(page, id)
  await dialog.getByRole('button', { name: 'Campingplatz', exact: true }).click()
  await page.getByPlaceholder('Name, Ort, Bundesland oder Land eingeben…').fill(plaetze[0]!.name)
  await page.getByRole('option', { name: new RegExp(plaetze[0]!.name) }).click()
  await expect(dialog.getByRole('button', { name: /^Station 3/ })).toBeVisible()
  await dialog.getByLabel('Platznummer', { exact: true }).fill('C 3')
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  const { data } = await holeJson<Detail>(page.request, `/api/vacations/${id}`)
  expect(data.stays.map((s) => [s.campingplatz_id, s.platznummer ?? ''])).toEqual([
    [plaetze[0]!.id, ''],
    [plaetze[1]!.id, ''],
    [plaetze[0]!.id, 'C 3'],
  ])
})

test('Urlaub am Smartphone: Balken einer langen Rundreise lässt sich scrollen', async ({ page }) => {
  await page.setViewportSize(PHONE)
  const { id, titel, plaetze } = await legeUrlaubAn(
    page.request,
    Array.from({ length: 14 }, (_, i) => ({ ab: i * 2, naechte: i === 6 ? 1 : 2 }))
  )
  const dialog = await oeffneUrlaub(page, id)
  const balken = dialog.getByRole('group', { name: 'Nächte je Station' })
  await bild(page, 'urlaub-lang-phone')

  const masse = await balken.evaluate((el) => ({
    scrollt: el.scrollWidth > el.clientWidth + 40,
    schmalste: Math.min(...[...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().width)),
    niedrigste: Math.min(...[...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height)),
  }))
  expect(masse.scrollt).toBe(true)
  expect(masse.schmalste).toBeGreaterThanOrEqual(44)
  expect(masse.niedrigste).toBeGreaterThanOrEqual(44)
  // Die Seite selbst wird dadurch nicht breiter
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width)

  const letzte = dialog.getByRole('button', { name: new RegExp(`^Station 14: ${plaetze[13]!.name}`) })
  await expect(letzte).not.toBeInViewport({ ratio: 0.5 })
  await balken.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
  await expect(letzte).toBeInViewport({ ratio: 0.9 })
  await bild(page, 'urlaub-lang-phone-ende')
  await letzte.click()
  await expect(dialog.getByRole('heading', { name: plaetze[13]!.name }).first()).toBeVisible()
  await bild(page, 'urlaub-station-phone')

  // Zurück-Taste: erst zur Übersicht, dann schließt der Dialog
  await page.goBack()
  await expect(dialog.getByRole('button', { name: new RegExp(`^${titel}`) })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeVisible()
  await dunkel(page)
  await bild(page, 'urlaub-lang-phone-dunkel')
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/urlaube/${id}`))
})

async function legeGegenstandAn(request: APIRequestContext) {
  const { id: haupt } = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('Haupt') })
  const { id: kategorieId } = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('Kleidung'),
    hauptkategorieId: haupt,
  })
  const was = unique('Socken')
  await apiJson(request, 'POST', '/api/equipment-items', {
    was,
    kategorie_id: kategorieId,
    einzelgewicht: 0.1,
    standard_anzahl: 2,
    status: 'Normal',
    mitreisenden_typ: 'alle',
  })
  return was
}

async function oeffneGegenstand(page: Page, was: string) {
  await gotoHydrated(page, '/ausruestung')
  await page.getByPlaceholder(/such/i).fill(was)
  const zeile = page.locator('div.group', { hasText: was })
  await expect(zeile).toBeVisible()
  // Das Menü der Zeile erscheint erst beim Mouseover
  await zeile.hover()
  await zeile.getByRole('button', { name: /aktionen|menü/i }).last().click()
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  return dialog
}

type Gegenstaende = {
  data: { was: string; status: string; mitreisenden_typ: string; mengenregel: { reserve?: number } | null }[]
}
const holeGegenstand = async (request: APIRequestContext, was: string) =>
  (await holeJson<Gegenstaende>(request, `/api/equipment-items?_=${Date.now()}`)).data.find((e) => e.was === was)

test('Ausrüstung am PC: Mengenregel über Schritte einstellen, fest Installiertes ohne Regel', async ({ page }) => {
  const was = await legeGegenstandAn(page.request)
  let dialog = await oeffneGegenstand(page, was)
  await bild(page, 'ausr-pc')
  await expect(dialog.getByRole('button', { name: /^Menge/ }).first()).toContainText('0,1 kg')
  await dialog.getByRole('button', { name: /^Menge/ }).first().click()
  await dialog.getByRole('radio', { name: 'Nach Reisedauer' }).click()
  await dialog.getByRole('button', { name: 'Reserve erhöhen' }).click()
  await dialog.getByRole('button', { name: 'Reserve erhöhen' }).click()
  await expect(dialog.getByRole('button', { name: /^Menge/ }).first()).toContainText('Reserve')
  await bild(page, 'ausr-menge-pc')
  await dunkel(page)
  await bild(page, 'ausr-menge-pc-dunkel')
  await dialog.getByRole('button', { name: /^Packen/ }).click()
  await bild(page, 'ausr-packen-pc-dunkel')
  await dialog.getByRole('radio', { name: 'Pauschal' }).click()
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
  await expect
    .poll(async () => (await holeGegenstand(page.request, was))?.mengenregel?.reserve ?? 0, { timeout: 30_000 })
    .toBeGreaterThan(0)
  expect((await holeGegenstand(page.request, was))?.mitreisenden_typ).toBe('pauschal')

  dialog = await oeffneGegenstand(page, was)
  await dialog.getByRole('radio', { name: 'Fest Installiert' }).click()
  await dialog.getByRole('button', { name: /^Menge/ }).first().click()
  await expect(dialog.getByText('Bei fest Installiertem gilt immer eine feste Anzahl.')).toBeVisible()
  await expect(dialog.getByRole('radio', { name: 'Nach Reisedauer' })).toHaveCount(0)
  await bild(page, 'ausr-fest-pc')
})

test('Ausrüstung am Smartphone: Sprungmarken und Zurück-Taste', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await gotoHydrated(page, '/ausruestung')
  await page.getByRole('button', { name: 'Gegenstand hinzufügen' }).click()
  const dialog = page.getByRole('dialog')
  // Neue Einträge beginnen beim Namen
  await expect(dialog.locator('#add-eq-was')).toBeVisible()
  await bild(page, 'ausr-neu-phone')
  const marken = dialog.getByRole('navigation', { name: 'Bereiche' })
  await marken.getByRole('button', { name: 'Menge' }).click()
  await dialog.getByRole('radio', { name: 'Nach Reisedauer' }).click()
  await bild(page, 'ausr-menge-phone')
  await marken.getByRole('button', { name: 'Packen' }).click()
  await expect(dialog.getByText('Einmal für alle, ein gemeinsamer Haken.')).toBeVisible()
  await bild(page, 'ausr-packen-phone')
  await page.goBack()
  await expect(marken).toBeHidden()
  await bild(page, 'ausr-uebersicht-phone')

  // Pflichtfeld fehlt: Speichern führt zum Bereich, in dem es steht
  await dialog.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  await expect(dialog.locator('#add-eq-was')).toBeVisible()
  await page.goBack()
  await page.goBack()
  await expect(dialog).toBeHidden()
})

test('Zurück-Geste im Bereich läuft ohne Verlaufsschritt', async ({ page }) => {
  await page.setViewportSize(PHONE)
  // Die Geste selbst lässt sich nicht nachstellen – `requestClose` löst dasselbe Ereignis aus
  await page.addInitScript(() => {
    type Watcher = { requestClose(): void; destroy(): void }
    const w = window as unknown as { CloseWatcher: new () => Watcher; offene: Set<Watcher>; popstates: number }
    const Original = w.CloseWatcher
    w.offene = new Set()
    w.popstates = 0
    window.addEventListener('popstate', () => w.popstates++)
    w.CloseWatcher = class extends Original {
      constructor() {
        super()
        w.offene.add(this)
        ;(this as unknown as EventTarget).addEventListener('close', () => w.offene.delete(this))
      }
      destroy() {
        w.offene.delete(this)
        super.destroy()
      }
    }
  })
  const stand = () =>
    page.evaluate(() => {
      const w = window as unknown as { offene: Set<unknown>; popstates: number }
      return { offen: w.offene.size, popstates: w.popstates }
    })
  const geste = () =>
    page.evaluate(() => {
      const [oben] = [...(window as unknown as { offene: Set<{ requestClose: () => void }> }).offene]
      oben!.requestClose()
    })

  await gotoHydrated(page, '/ausruestung')
  await page.getByRole('button', { name: 'Gegenstand hinzufügen' }).click()
  const dialog = page.getByRole('dialog')
  const marken = dialog.getByRole('navigation', { name: 'Bereiche' })
  await expect(marken).toBeVisible()
  for (let i = 0; i < 2; i++) {
    await expect.poll(stand).toEqual({ offen: 1, popstates: 0 })
    await geste()
    await expect(marken).toBeHidden()
    await expect(dialog).toBeVisible()
    await expect.poll(stand).toEqual({ offen: 0, popstates: 0 })
    if (i === 0) await dialog.getByRole('button', { name: /^Packen/ }).click()
  }
  // In der Übersicht schließt Zurück wie bisher den Dialog
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/ausruestung/)
})

for (const bewegung of ['no-preference', 'reduce'] as const) {
  test(`Bereichswechsel am Smartphone gleitet in die passende Richtung (${bewegung})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: bewegung })
    await page.setViewportSize(PHONE)
    await page.addInitScript(() => {
      const w = window as unknown as { starts: string[] }
      w.starts = []
      const original = Element.prototype.animate
      Element.prototype.animate = function (keyframes, optionen) {
        const erstes = Array.isArray(keyframes) ? keyframes[0]?.transform : undefined
        if (typeof erstes === 'string' && erstes.startsWith('translateX')) w.starts.push(erstes)
        return original.call(this, keyframes, optionen)
      }
    })
    const starts = () => page.evaluate(() => (window as unknown as { starts: string[] }).starts.splice(0))
    const erwarte = async (px: number) =>
      expect(await starts()).toEqual(bewegung === 'reduce' ? [] : [`translateX(${px}px)`])

    await gotoHydrated(page, '/ausruestung')
    await page.getByRole('button', { name: 'Gegenstand hinzufügen' }).click()
    const dialog = page.getByRole('dialog')
    const marken = dialog.getByRole('navigation', { name: 'Bereiche' })
    await expect(marken).toBeVisible()
    // Beim Öffnen bewegt sich nur der Dialog
    expect(await starts()).toEqual([])

    await marken.getByRole('button', { name: 'Packen' }).click()
    await expect(dialog.getByRole('radio', { name: 'Pauschal' })).toBeVisible()
    await erwarte(28)
    await marken.getByRole('button', { name: 'Menge' }).click()
    await expect(dialog.getByRole('radio', { name: 'Feste Menge' })).toBeVisible()
    await erwarte(-28)
    await dialog.getByRole('button', { name: 'Zur Übersicht' }).click()
    await expect(marken).toBeHidden()
    await erwarte(-28)
    await dialog.getByRole('button', { name: /^Details/ }).click()
    await expect(marken).toBeVisible()
    await erwarte(28)
    await page.goBack()
    await expect(marken).toBeHidden()
    await erwarte(-28)
  })
}

test('Neuer Campingplatz aus dem Urlaub heraus: Zurück schließt nur ihn, angelegt wird er zur Station', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.route('https://maps.googleapis.com/**', (r) => r.abort())
  const { id } = await legeUrlaubAn(page.request, [{ ab: 0, naechte: 3 }])
  await gotoHydrated(page, `/urlaube/${id}`)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  const urlaub = page.getByRole('dialog', { name: 'Urlaub bearbeiten' })
  const neu = page.getByRole('dialog', { name: 'Neuer Campingplatz' })
  const oeffnen = async () => {
    await urlaub.getByRole('button', { name: 'Campingplatz', exact: true }).click()
    await page.getByRole('button', { name: 'Neuen Campingplatz anlegen' }).click()
    await expect(neu).toBeVisible()
  }
  await oeffnen()
  await page.goBack()
  await page.goBack()
  await expect(neu).toBeHidden()
  await expect(urlaub).toBeVisible()

  await oeffnen()
  const name = unique('Waldcamping')
  await expect(neu.getByLabel('Name *')).toBeVisible({ timeout: 30_000 })
  await neu.getByLabel('Name *').fill(name)
  await neu.getByLabel('Ort *').fill('Kassel')
  for (let i = 0; i < 3; i++) await neu.getByRole('button', { name: /^Weiter zu/ }).click()
  await neu.getByRole('button', { name: 'Campingplatz anlegen' }).click()
  await expect(neu).toBeHidden({ timeout: 60_000 })
  await expect(urlaub.getByText(name).first()).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/urlaube/${id}`))
})
