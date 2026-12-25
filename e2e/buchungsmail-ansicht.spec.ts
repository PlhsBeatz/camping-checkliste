import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Buchungsmails in der App lesen (#201): Original aus R2, abgeschottete Anzeige, Ersatztext. */
test.use({ serviceWorkers: 'block', hasTouch: true })

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const wrangler = (...args: string[]) =>
  execFileSync(process.execPath, [join('node_modules', 'wrangler', 'bin', 'wrangler.js'), ...args, '--local', '--env', 'e2e'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
  })

const EML = [
  'Subject: Buchung', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=x', '',
  '--x', 'Content-Type: text/html; charset=utf-8', '',
  `<html><head><meta http-equiv="refresh" content="0;url=https://boese.example/"></head>
   <body onload="document.body.dataset.skript='1'"><h1>Buchungsbestätigung</h1>
   <script>document.body.dataset.skript='1'</script>
   <table width="640" style="width:640px"><tr><td width="640"><div style="width:640px;padding:20px">Stellplatz 42 ${'mit Strom und Wasser direkt am See '.repeat(60)}</div></td></tr></table>
   <img src="cid:logo@platz" alt="Logo"><img src="https://zaehlpixel.example/p.png" alt="Pixel">
   <a href="https://platz.example/buchung">Zur Buchung</a> <a href="javascript:alert(1)">Falle</a></body></html>`,
  '--x', 'Content-Type: image/png', 'Content-ID: <logo@platz>', 'Content-Transfer-Encoding: base64', '', PNG,
  '--x', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename="Rechnung.pdf"', 'Content-Transfer-Encoding: base64', '', 'JVBERi0xLjQK',
  '--x--', '',
].join('\r\n')

const bild = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png` })
  }
}

/** Original wie beim Empfang im Team-Bereich ablegen */
function legeOriginalAb(): { id: string; key: string } {
  const id = unique('mail').replace(/[^A-Za-z0-9-]/g, '-')
  const key = `m/mandant_bestand/booking-eml/${id}.eml`
  const ordner = mkdtempSync(join(tmpdir(), 'mail-'))
  try {
    writeFileSync(join(ordner, 'mail.eml'), EML)
    wrangler('r2', 'object', 'put', `camping-packliste-photos-e2e/${key}`, '--file', join(ordner, 'mail.eml'))
  } finally {
    rmSync(ordner, { recursive: true })
  }
  return { id, key }
}

const originalVorhanden = (key: string): boolean => {
  try {
    return wrangler('r2', 'object', 'get', `camping-packliste-photos-e2e/${key}`, '--pipe').length > 0
  } catch {
    return false
  }
}

test('Buchungsmail: Original lesen, Skripte und externe Bilder gesperrt, Ersatztext', async ({ page, request }) => {
  const platz = (
    await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
      name: unique('Mailplatz'), land: 'Deutschland', ort: 'Ort', platz_typ: 'Urlaubsplatz',
    })
  ).data.id
  const urlaub = (
    await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
      titel: unique('Mailurlaub'), startdatum: '2027-07-01', enddatum: '2027-07-08',
    })
  ).data.id
  await apiJson(request, 'PUT', '/api/vacations/campingplaetze', {
    urlaubId: urlaub, stays: [{ campingplatzId: platz, startDatum: '2027-07-01', endDatum: '2027-07-08' }],
  })
  const { id, key } = legeOriginalAb()
  // Schlüssel nur am Import – wie bei Mails, die vor #201 zugeordnet wurden
  wrangler(
    'd1', 'execute', 'camping-db-e2e', '--command',
    `INSERT INTO booking_import_pending (id, status, quelle, r2_object_key) VALUES ('${id}', 'confirmed', 'email_forward', '${key}');
     INSERT INTO urlaub_campingplatz_emails (id, stay_id, email_typ, betreff, absender, empfangen_am, inhalt_text, import_pending_id)
       SELECT '${id}-a', id, 'buchungsbestaetigung', 'Ihre Buchung', 'info@platz.example', '2027-01-02T10:00:00Z', 'Kurztext', '${id}' FROM urlaub_campingplaetze WHERE urlaub_id = '${urlaub}';
     INSERT INTO urlaub_campingplatz_emails (id, stay_id, email_typ, betreff, inhalt_text)
       SELECT '${id}-b', id, 'sonstiges', 'Nur Text', 'Eingefügter Text' FROM urlaub_campingplaetze WHERE urlaub_id = '${urlaub}'`
  )
  const detail = (await (await request.get(`/api/vacations/${urlaub}`)).json()) as { data: { stays: { id: string }[] } }
  const stay = detail.data.stays[0]!.id

  const extern: string[] = []
  await page.route(/\.example\//, (r) => {
    extern.push(r.request().url())
    return r.fulfill({ contentType: 'image/png', body: Buffer.from(PNG, 'base64') })
  })
  await page.setViewportSize({ width: 390, height: 800 })
  await gotoHydrated(page, `/urlaube/${urlaub}?auswahl=station:${stay}&tab=emails`)
  await page.getByRole('button', { name: /Ihre Buchung/ }).click()

  const dialog = page.getByRole('dialog')
  const mail = dialog.frameLocator('iframe')
  await expect(mail.getByRole('heading', { name: 'Buchungsbestätigung' })).toBeVisible()
  await expect(dialog).toContainText('info@platz.example')
  await expect(mail.getByAltText('Logo')).toHaveAttribute('src', /^data:image\/png/)
  await expect(mail.getByRole('link', { name: 'Zur Buchung' })).toHaveAttribute('target', '_blank')
  await expect(mail.getByText('Falle')).not.toHaveAttribute('href')
  await expect(mail.locator('body')).not.toHaveAttribute('data-skript')
  expect(extern).toEqual([])
  // Feste Breite bricht um statt übers iframe hinauszuragen, die Schrift bleibt in Originalgröße
  const masse = await dialog.locator('iframe').evaluate((el: HTMLIFrameElement) => ({
    breite: el.clientWidth,
    inhalt: el.contentDocument!.documentElement.scrollWidth,
    tabelle: el.contentDocument!.querySelector('table')!.getBoundingClientRect().right,
    zoom: el.contentDocument!.body.style.zoom,
  }))
  expect(masse.inhalt).toBeLessThanOrEqual(masse.breite)
  expect(masse.tabelle).toBeLessThanOrEqual(masse.breite + 1)
  expect(masse.zoom).toBe('1')
  // Wischen über der Mail scrollt die Schublade
  const scrollbereich = () => dialog.locator('iframe').evaluate((el) => el.closest('.overflow-y-auto')!.scrollTop)
  expect(await scrollbereich()).toBe(0)
  const cdp = await page.context().newCDPSession(page)
  const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 195, y }] })
  await finger('touchStart', 700)
  for (let y = 680; y >= 450; y -= 20) {
    await finger('touchMove', y)
    await page.waitForTimeout(16)
  }
  await finger('touchEnd')
  await expect.poll(scrollbereich).toBeGreaterThan(100)
  await expect(dialog).toBeVisible()
  await bild(page, 'mail-smartphone')

  await dialog.getByRole('button', { name: 'Bilder laden' }).click()
  await expect.poll(() => extern).toEqual(['https://zaehlpixel.example/p.png'])
  await expect(dialog.getByRole('link', { name: 'Rechnung.pdf', exact: true })).toHaveAttribute('href', /^blob:/)
  const download = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Rechnung.pdf herunterladen' }).click()
  expect((await download).suggestedFilename()).toBe('Rechnung.pdf')

  // Ohne Original: gespeicherter Text mit Hinweis; am PC als Dialog
  // (Größe nicht bei offener Schublade ändern – sie geht dann in der Historie zurück)
  await page.goto('about:blank')
  await page.setViewportSize({ width: 1280, height: 900 })
  await gotoHydrated(page, `/urlaube/${urlaub}?auswahl=station:${stay}&tab=emails`)
  await page.getByRole('button', { name: /Ihre Buchung/ }).click()
  await expect(mail.getByRole('heading', { name: 'Buchungsbestätigung' })).toBeVisible()
  await bild(page, 'mail-pc')
  // Mausrad über der Mail scrollt den Dialog (niedriges Fenster, damit er überläuft)
  await page.setViewportSize({ width: 1280, height: 420 })
  const rahmen = (await dialog.locator('iframe').boundingBox())!
  const sichtbar = (await dialog.boundingBox())!
  await page.mouse.move(rahmen.x + 100, (rahmen.y + sichtbar.y + sichtbar.height) / 2)
  await page.mouse.wheel(0, 150)
  await expect.poll(() => dialog.evaluate((el) => el.scrollTop)).toBeGreaterThan(50)
  await page.setViewportSize({ width: 1280, height: 900 })
  await dialog.evaluate((el) => el.scrollTo(0, 0))
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: /Nur Text/ }).click()
  await expect(dialog).toContainText('Das Original ist nicht gespeichert')
  await expect(dialog).toContainText('Eingefügter Text')
  await expect(dialog.locator('iframe')).toHaveCount(0)
  await bild(page, 'mail-ohne-original')

  // Mit dem Urlaub verschwinden Aufenthalt, Mail und Originaldatei
  expect(originalVorhanden(key)).toBe(true)
  const geloescht = await request.delete(`/api/vacations?id=${urlaub}`)
  expect(geloescht.ok(), await geloescht.text()).toBeTruthy()
  expect(originalVorhanden(key)).toBe(false)
})

test('Import-Dialog: noch nicht zugeordnete Buchungsmail lesen', async ({ page }) => {
  // Ohne OPENROUTER_API_KEY (CI) ist das Modul aus – hier unabhängig von der Umgebung einschalten
  await page.route('**/api/auth/me', async (r) => {
    const res = await r.fetch()
    const json = (await res.json()) as { user: { module: string[] } }
    json.user.module = ['buchungsimport']
    await r.fulfill({ response: res, json })
  })
  const { id, key } = legeOriginalAb()
  const betreff = `Neue Buchung ${id}`
  wrangler(
    'd1', 'execute', 'camping-db-e2e', '--command',
    `INSERT INTO booking_import_pending (id, quelle, betreff, absender, inhalt_text, r2_object_key)
       VALUES ('${id}', 'email_forward', '${betreff}', 'info@platz.example', 'Kurztext', '${key}')`
  )
  try {
    for (const [name, size] of [
      ['smartphone', { width: 390, height: 800 }],
      ['pc', { width: 1280, height: 900 }],
    ] as const) {
      // Größe nicht bei offener Schublade ändern – sie geht dann in der Historie zurück
      await page.goto('about:blank')
      await page.setViewportSize(size)
      await gotoHydrated(page, '/urlaube?bookingImport=1')
      const importDialog = page.getByRole('dialog', { name: /Buchung importieren/ })
      await importDialog.getByRole('button', { name: `E-Mail lesen: ${betreff}` }).click()
      const ansicht = page.getByRole('dialog', { name: betreff })
      await expect(ansicht.frameLocator('iframe').getByRole('heading', { name: 'Buchungsbestätigung' })).toBeVisible()
      await bild(page, `import-mail-${name}`)
      // Schließen führt zurück zum Import-Dialog
      if (name === 'pc') await ansicht.getByRole('button', { name: 'Close' }).click()
      else await page.goBack()
      await expect(ansicht).toHaveCount(0)
      await expect(importDialog).toBeVisible()
      await bild(page, `import-dialog-${name}`)
    }
  } finally {
    // Offene Importe sonst in anderen Specs sichtbar (Zähler, Hinweis)
    wrangler('d1', 'execute', 'camping-db-e2e', '--command', `DELETE FROM booking_import_pending WHERE id = '${id}'`)
  }
})
