#!/usr/bin/env node
/**
 * Screenshots für das Nutzerhandbuch aufnehmen → `docs/bilder/*.webp`.
 *   node scripts/doku/screenshots.mjs                alle
 *   node scripts/doku/screenshots.mjs heute reise    nur Motive, deren Name so beginnt
 * Voraussetzung: Demo-Daten angelegt und Server gestartet (siehe README.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { DEMO_LOGIN, UHR_DATEI } from './server.mjs'
import { MOTIVE, ZEITEN } from './motive.mjs'

const hier = dirname(fileURLToPath(import.meta.url))
const ziel = join(hier, '..', '..', 'docs', 'bilder')
mkdirSync(ziel, { recursive: true })
// sharp kommt mit Next.js ins Projekt, ist aber keine direkte Abhängigkeit
const require = createRequire(import.meta.url)
const sharp = createRequire(require.resolve('next/package.json'))('sharp')

const BASIS = 'http://localhost:3100'
const GERAETE = {
  handy: { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  pc: { viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1.5 },
}
const filter = process.argv.slice(2)
const motive = MOTIVE.filter((m) => filter.length === 0 || filter.some((f) => m.name.startsWith(f)))
const uhrStellen = async (zeit) => {
  writeFileSync(UHR_DATEI, zeit)
  await new Promise((r) => setTimeout(r, 1500))
}

const browser = await chromium.launch()
// Anmelden bei echter Uhrzeit – sonst wäre die Sitzung aus der Vergangenheit sofort abgelaufen
await uhrStellen(new Date().toISOString())
const tuer = await browser.newContext({ baseURL: BASIS })
const anmeldung = await tuer.request.post('/api/auth/login', { data: DEMO_LOGIN })
if (!anmeldung.ok()) throw new Error(`Anmeldung: ${anmeldung.status()} ${await anmeldung.text()}`)
const sitzung = await tuer.storageState()

const wetter = (url) => {
  const start = new URL(url).searchParams.get('start')
  const ende = new URL(url).searchParams.get('end')
  if (start > '2026-08-10')
    return { kind: 'climate', climate: { fromYear: 2016, toYear: 2025, sampleDays: 80, tripDays: 8, avgTempMax: 13, avgTempMin: 8, avgPrecipitationMm: 3, rainDayShare: 0.45, avgSunshineHours: 4 } }
  const muster = [[1, 25, 14, 0, 5], [0, 28, 16, 0, 0], [2, 27, 17, 0.2, 20], [61, 22, 15, 6, 80], [3, 23, 13, 0.4, 25], [1, 26, 15, 0, 5], [0, 29, 17, 0, 0], [95, 24, 16, 9, 75], [1, 24, 12, 0, 10]]
  const days = []
  for (let t = Date.parse(start), i = 0; t <= Date.parse(ende); t += 864e5, i++) {
    const [code, tempMax, tempMin, precipitationMm, precipitationProbability] = muster[(i + (start > '2026-07-20' ? 4 : 0)) % muster.length]
    days.push({ date: new Date(t).toISOString().slice(0, 10), code, tempMax, tempMin, precipitationMm, precipitationProbability, windGustsKmh: 22 })
  }
  return { kind: 'forecast', days, availableFrom: null, complete: true }
}

/** Warten, bis Platzhalter verschwunden und sichtbare Bilder da sind. */
const geladen = (page) =>
  page.waitForFunction(
    () =>
      ![...document.querySelectorAll('.animate-pulse')].some((e) => e.getClientRects().length) &&
      [...document.images].every((b) => b.complete || b.getBoundingClientRect().top > innerHeight),
    null,
    { timeout: 30_000 }
  )

/** Alle Motive eines Zeitpunkts nacheinander, je Gerät eine eigene Sitzung. */
async function aufnehmen(zeitpunkt, geraet, liste) {
  const kontext = await browser.newContext({
    ...GERAETE[geraet], baseURL: BASIS, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block', colorScheme: 'light',
    permissions: ['geolocation'], storageState: sitzung,
  })
  await kontext.addInitScript((jetzt) => {
    const Echt = Date
    const versatz = Echt.parse(jetzt) - Echt.now()
    window.Date = class extends Echt {
      constructor(...a) {
        if (a.length === 0) super(Echt.now() + versatz)
        else super(...a)
      }
      static now() {
        return Echt.now() + versatz
      }
    }
    localStorage.setItem('campcheck.hidePackedDefault', '0')
    localStorage.setItem('campingplaetze-table-prefs-v1', JSON.stringify({ filterWunsch: 'all' }))
  }, ZEITEN[zeitpunkt])
  await kontext.route(/\/api\/weather\?/, (r) => r.fulfill({ json: { success: true, data: wetter(r.request().url()) } }))

  for (const m of liste) {
    const page = await kontext.newPage()
    try {
      if (m.vorher) await m.vorher({ page, kontext })
      if (m.hoehe) await page.setViewportSize({ width: m.breite ?? GERAETE[geraet].viewport.width, height: m.hoehe })
      await page.goto(m.pfad, { waitUntil: 'load', timeout: 90_000 })
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
      await geladen(page)
      if (m.aktion) await m.aktion(page)
      await page.addStyleTag({ content: 'nextjs-portal,[data-sonner-toaster]{display:none!important} *{caret-color:transparent!important}' })
      await geladen(page)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(m.warten ?? 900)
      const bild = await page.screenshot({ clip: m.ausschnitt ? await m.ausschnitt(page) : undefined })
      writeFileSync(join(ziel, `${m.name}.webp`), await rahmen(bild, geraet))
      console.log(`✓ ${m.name}`)
    } catch (fehler) {
      await page.screenshot({ path: join(ziel, `FEHLER-${m.name}.png`) }).catch(() => {})
      console.log(`✗ ${m.name}: ${String(fehler.message).split('\n').slice(0, 3).join(' | ')}`)
      process.exitCode = 1
    }
    await page.close()
  }
  await kontext.close()
}

/** Schmaler Geräterahmen mit runden Ecken und durchsichtigem Rand – passt zu hellem und dunklem Hintergrund. */
async function rahmen(png, geraet) {
  const handy = geraet === 'handy'
  const breite = handy ? 640 : 1600
  const innen = await sharp(png).resize({ width: breite }).toBuffer({ resolveWithObject: true })
  const { width: w, height: h } = innen.info
  const rand = handy ? 14 : 3
  const radius = handy ? 52 : 16
  const maske = Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${radius}" fill="#fff"/></svg>`)
  const rund = await sharp(innen.data).ensureAlpha().composite([{ input: maske, blend: 'dest-in' }]).png().toBuffer()
  const [W, H] = [w + 2 * rand, h + 2 * rand]
  const huelle = Buffer.from(`<svg width="${W}" height="${H}"><rect width="${W}" height="${H}" rx="${radius + rand}" fill="${handy ? '#23271f' : '#b9bdb3'}"/></svg>`)
  return sharp(huelle).composite([{ input: rund, left: rand, top: rand }]).webp({ quality: 82, alphaQuality: 90 }).toBuffer()
}

for (const zeitpunkt of Object.keys(ZEITEN)) {
  const jetzt = motive.filter((m) => m.zeit === zeitpunkt)
  if (jetzt.length === 0) continue
  await uhrStellen(ZEITEN[zeitpunkt])
  await Promise.all(Object.keys(GERAETE).map((g) => aufnehmen(zeitpunkt, g, jetzt.filter((m) => m.geraet === g))))
}
await browser.close()
