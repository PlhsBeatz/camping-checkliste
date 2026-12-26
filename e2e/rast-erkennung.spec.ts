import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

/**
 * Rastplatz-Vorschlag an Reisetagen (#215) in der ganzen App: GPS mit wanderndem Fehler und ohne
 * gemeldetes Tempo, vorgespulte Uhr, App im Hintergrund, Funkloch. Urlaub, Strecke und Ortssuche
 * kommen aus dem Test – die E2E-Datenbank bleibt unberührt.
 */
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } })

type Punkt = { lat: number; lng: number }
const ZUHAUSE: Punkt = { lat: 50.95, lng: 7.0 }
const RAST_1: Punkt = { lat: 51.6, lng: 7.8 }
const RAST_2: Punkt = { lat: 52.9, lng: 9.4 }
const ABREISE = '2027-03-27T09:00:00Z'
const VORABEND = '2027-03-26T19:00:00Z'

const platz = (id: string, name: string, p: Punkt) => ({ id, name, ...p })
const URLAUB = {
  id: 'rast-urlaub',
  titel: 'Ostern am Meer',
  startdatum: '2027-03-27',
  abfahrtdatum: null,
  enddatum: '2027-04-04',
  reiseziel_name: 'Fehmarn',
}
const AUFENTHALTE = [
  {
    id: 'stay-1',
    urlaub_id: URLAUB.id,
    sort_index: 0,
    start_datum: '2027-03-27',
    end_datum: '2027-04-04',
    campingplatz: platz('platz-a', 'Platz A', { lat: 54.44, lng: 11.19 }),
  },
]

type Optionen = {
  zeit?: string
  ort?: Punkt
  pfad?: string
  /** Abstand des gefundenen Orts vom Standort */
  ortAbstandM?: number
  netz?: boolean
}

async function starteApp(page: Page, opt: Optionen = {}) {
  const lage = { netz: opt.netz ?? true, suchen: [] as string[], gespeichert: [] as string[] }
  const json = (data: unknown) => ({ json: { success: true, data } })

  await page.route(/\/api\/vacations(\?.*)?$/, (r) => (lage.netz ? r.fulfill(json([URLAUB])) : r.abort()))
  await page.route(new RegExp(`/api/vacations/${URLAUB.id}$`), (r) =>
    lage.netz ? r.fulfill(json({ vacation: URLAUB, stays: AUFENTHALTE })) : r.abort()
  )
  await page.route('**/api/profile/home-location', (r) =>
    lage.netz
      ? r.fulfill(json({ heimat_adresse: 'Test', heimat_lat: ZUHAUSE.lat, heimat_lng: ZUHAUSE.lng }))
      : r.abort()
  )
  await page.route('**/api/routes/campingplatz', (r) =>
    lage.netz ? r.fulfill(json({ distanceKm: 560, durationMinutes: 400, provider: 'haversine' })) : r.abort()
  )
  await page.route('**/api/places/nearby', (r) => {
    const { lat, lng } = r.request().postDataJSON() as Punkt
    const name = Math.abs(lat - RAST_1.lat) < Math.abs(lat - RAST_2.lat) ? 'Rasthof Eins' : 'Rasthof Zwei'
    lage.suchen.push(name)
    const ort = { lat: lat + (opt.ortAbstandM ?? 80) / 111_320, lng }
    return r.fulfill(
      json([{ placeId: name, name, address: 'A 1', ...ort, ort: null, bundesland: null, land: null, kategorie: 'rastplatz' }])
    )
  })
  await page.route(/\/api\/rastplaetze(\?.*)?$/, async (r) => {
    if (r.request().method() !== 'POST') return r.fulfill(json([]))
    const body = r.request().postDataJSON() as Punkt & { name: string; bewertung: string }
    lage.gespeichert.push(`${body.name}: ${body.bewertung}`)
    return r.fulfill(json({ id: 'neu', ...body, is_archived: false }))
  })

  await page.clock.install({ time: new Date(opt.zeit ?? ABREISE) })
  await page.addInitScript((ort) => {
    const gps = { ...ort, an: true, aussetzer: false, starts: 0 }
    Object.assign(window, { __gps: gps })
    const r = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2
    let x = 0
    let y = 0
    const position = () => {
      x = 0.9 * x + 3 * r()
      y = 0.9 * y + 3 * r()
      return {
        timestamp: Date.now(),
        coords: { latitude: gps.lat + y / 111_320, longitude: gps.lng + x / 68_000, accuracy: 15, speed: null },
      }
    }
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: (p: unknown) => void) => window.setTimeout(() => ok(position()), 500),
        watchPosition: (ok: (p: unknown) => void, fehler: (e: unknown) => void) => {
          gps.starts++
          return window.setInterval(() => {
            if (!gps.an) return
            if (gps.aussetzer) fehler({ code: 3 })
            else ok(position())
          }, 1100)
        },
        clearWatch: (id: number) => window.clearInterval(id),
      },
    })
  }, opt.ort ?? RAST_1)
  await page.goto(opt.pfad ?? '/')
  return lage
}

type Gps = Punkt & { an: boolean; aussetzer: boolean; starts: number }
const gps = (page: Page, werte: Partial<Gps>) =>
  page.evaluate((w) => void Object.assign((window as unknown as { __gps: Gps }).__gps, w), werte)
const gpsLaeuft = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => (window as unknown as { __gps: Gps }).__gps.starts), { timeout: 60_000 })
    .toBeGreaterThan(0)

const vorschlag = (page: Page) => page.getByRole('region', { name: 'Rastplatz hinzufügen?' })

/** Uhr sekundenweise vorspulen; liefert alle Texte, die der Vorschlag dabei gezeigt hat */
async function vorspulen(page: Page, sekunden: number, bisSichtbar = false): Promise<string[]> {
  const gesehen = new Set<string>()
  for (let i = 0; i < sekunden; i++) {
    await page.clock.runFor(1000)
    await page.evaluate(() => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0) }))
    for (const text of await vorschlag(page).allInnerTexts()) gesehen.add(text)
    if (bisSichtbar && gesehen.size > 0) break
  }
  return [...gesehen]
}

/** App liegt im Hintergrund: Uhr springt, GPS schweigt, danach evtl. an einem anderen Ort */
async function hintergrund(page: Page, dauer: string, ort: Punkt) {
  await gps(page, { an: false })
  await page.clock.fastForward(dauer)
  await gps(page, ort)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

test('Vorschlag nach kurzem Halt, nach dem Speichern bleibt er auch bei GPS-Aussetzern weg', async ({ page }) => {
  const lage = await starteApp(page)
  await gpsLaeuft(page)
  await vorspulen(page, 25, true)
  await expect(vorschlag(page)).toContainText('Rasthof Eins')

  await vorschlag(page).getByRole('button', { name: 'Empfehlung' }).click()
  await expect(vorschlag(page)).toHaveCount(0)
  expect(lage.gespeichert).toEqual(['Rasthof Eins: empfehlung'])

  await gps(page, { aussetzer: true })
  await vorspulen(page, 5)
  await gps(page, { aussetzer: false })
  expect(await vorspulen(page, 30)).toEqual([])
  expect(lage.suchen).toHaveLength(1)
})

test('GPS-Aussetzer: Vorschlag bleibt stehen, geschlossen kommt er nicht wieder', async ({ page }) => {
  await starteApp(page)
  await gpsLaeuft(page)
  await vorspulen(page, 25, true)
  await gps(page, { aussetzer: true })
  await vorspulen(page, 5)
  await expect(vorschlag(page)).toContainText('Rasthof Eins')
  await vorschlag(page).getByRole('button', { name: 'Hinweis schließen' }).click()
  await gps(page, { aussetzer: false })
  expect(await vorspulen(page, 30)).toEqual([])
})

test('am Vorabend geöffnet, am Rastplatz nur aus dem Hintergrund geholt', async ({ page }) => {
  await starteApp(page, { zeit: VORABEND, ort: ZUHAUSE })
  // Erst wenn die Daten da sind, ist der Fall aussagekräftig – am Vorabend läuft kein GPS
  await page.waitForResponse(new RegExp(`/api/vacations/${URLAUB.id}$`), { timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'Ich mache gerade Rast' })).toHaveCount(0)

  await hintergrund(page, '14:00:00', RAST_1)
  await gpsLaeuft(page)
  await gps(page, { an: true })
  await vorspulen(page, 25, true)
  await expect(vorschlag(page)).toContainText('Rasthof Eins')
})

test('nächster Rastplatz nach zwei Stunden im Hintergrund: nie der vorherige', async ({ page }) => {
  await starteApp(page)
  await gpsLaeuft(page)
  await vorspulen(page, 25, true)
  await expect(vorschlag(page)).toContainText('Rasthof Eins')

  await hintergrund(page, '02:00:00', RAST_2)
  const vorErsterMessung = await vorspulen(page, 3)
  await gps(page, { an: true })
  const danach = await vorspulen(page, 25, true)
  await expect(vorschlag(page)).toContainText('Rasthof Zwei')
  expect([...vorErsterMessung, ...danach].filter((t) => t.includes('Rasthof Eins'))).toEqual([])
})

test('Funkloch: lädt später nach, danach genügen die Offline-Daten', async ({ page }) => {
  const lage = await starteApp(page, { netz: false })
  await page.waitForLoadState('networkidle')
  await vorspulen(page, 5)
  lage.netz = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  // Kein erfolgreicher Abruf vorher: spätestens der regelmäßige neue Versuch holt die Daten
  await vorspulen(page, 70, true)
  await expect(vorschlag(page)).toContainText('Rasthof Eins')

  lage.netz = false
  await page.reload()
  await gpsLaeuft(page)
  await vorspulen(page, 25, true)
  await expect(vorschlag(page)).toContainText('Rasthof Eins')
})

test('Stau auf freier Strecke: kein Vorschlag, Knopf „Ich mache gerade Rast“ hilft', async ({ page }) => {
  const lage = await starteApp(page, { ortAbstandM: 450 })
  await gpsLaeuft(page)
  expect(await vorspulen(page, 30)).toEqual([])
  expect(lage.suchen).toHaveLength(1)

  await page.getByRole('button', { name: 'Ich mache gerade Rast' }).click()
  await expect(vorschlag(page)).toContainText('Rasthof Eins')
  await expect(vorschlag(page)).toContainText('Orte in deiner Nähe.')
  // Gleicher Ort: Ergebnis wiederverwendet statt neuer Google-Anfrage
  expect(lage.suchen).toHaveLength(1)
})

test('Diagnose zeigt, was das Gerät meldet und woran es liegt', async ({ page }) => {
  await starteApp(page, { pfad: '/einstellungen/standort', ortAbstandM: 450 })
  await gpsLaeuft(page)
  await vorspulen(page, 30)
  await expect(page.getByText('± 15 m')).toBeVisible()
  await expect(page.getByText('Vom Gerät nicht gemeldet')).toBeVisible()
  await expect(page.getByText('Kein passender Ort im Umkreis von 300 m.', { exact: false })).toBeVisible()
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.getByText('Rastplatz-Erkennung prüfen').scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/rast-diagnose.png` })
  }
})

type Protokoll = { format: number; eintraege: Array<Record<string, unknown> & { typ: string }> }

async function protokollLaden(page: Page): Promise<Protokoll> {
  const [datei] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Als Datei speichern' }).click(),
  ])
  expect(datei.suggestedFilename()).toMatch(/^reiseprotokoll-.*\.json$/)
  return JSON.parse(await readFile(await datei.path(), 'utf8')) as Protokoll
}

test('Reiseprotokoll: zeichnet die Fahrt auf, lässt Orte in Heimatnähe weg, lässt sich speichern und löschen', async ({
  page,
}) => {
  const gesendet: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') gesendet.push(new URL(r.url()).pathname)
  })
  await starteApp(page, { pfad: '/einstellungen/standort', ortAbstandM: 450, ort: ZUHAUSE })
  await gpsLaeuft(page)
  await vorspulen(page, 8)
  await gps(page, RAST_1)
  await vorspulen(page, 30)
  await page.getByRole('button', { name: 'Hier fehlte ein Vorschlag' }).click()
  await vorspulen(page, 11)
  await expect(page.getByText(/^\d+ Einträge seit/)).toBeVisible()

  const { format, eintraege } = await protokollLaden(page)
  expect(format).toBe(1)
  const typen = new Set(eintraege.map((e) => e.typ))
  for (const typ of ['start', 'gps', 'lage', 'suche', 'markierung']) expect([...typen]).toContain(typ)
  const messungen = eintraege.filter((e) => e.typ === 'gps')
  expect(messungen.some((e) => e.ortWeg === true)).toBe(true)
  expect(messungen.some((e) => typeof e.lat === 'number')).toBe(true)
  expect(messungen.filter((e) => typeof e.lat === 'number' && Math.abs(e.lat - ZUHAUSE.lat) < 0.018)).toEqual([])
  expect(eintraege.find((e) => e.typ === 'markierung')).toMatchObject({ lage: { grund: 'keinOrt', reisetag: true } })
  expect(gesendet.filter((p) => p.includes('protokoll'))).toEqual([])
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.getByRole('button', { name: 'Als Datei speichern' }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/rast-protokoll.png` })
  }

  await page.getByRole('switch', { name: 'An Reisetagen aufzeichnen' }).click()
  await page.getByRole('button', { name: 'Löschen', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click()
  await vorspulen(page, 15)
  await expect(page.getByText('Noch keine Einträge')).toBeVisible()
})

test('Reiseprotokoll: Markierung geht auch, wenn kein Reisetag erkannt wurde', async ({ page }) => {
  await starteApp(page, { zeit: VORABEND, pfad: '/einstellungen/standort' })
  await expect(page.getByText('Noch keine Einträge')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Hier fehlte ein Vorschlag' }).click()
  await expect(page.getByText(/^1 Eintrag seit/)).toBeVisible()
  const { eintraege } = await protokollLaden(page)
  expect(eintraege).toHaveLength(1)
  expect(eintraege[0]).toMatchObject({ typ: 'markierung', lage: { reisetag: false } })
})
