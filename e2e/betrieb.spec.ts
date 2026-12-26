import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { ADMIN, gotoHydrated, unique } from './helpers'

/**
 * Betriebsbereich (#410): Aktionen je Team im Drei-Punkte-Menü, Löschen über den App-Dialog
 * (keine Browser-Bestätigung). Der E2E-Admin wird dafür in der E2E-DB zum Betreiber.
 */
function setzeBetreiber(wert: 0 | 1) {
  const wrangler = join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js')
  execFileSync(
    process.execPath,
    [wrangler, 'd1', 'execute', 'camping-db-e2e', '--local', '--env', 'e2e', '--command',
      `UPDATE users SET ist_betreiber = ${wert} WHERE email = '${ADMIN.email}'`],
    { stdio: 'ignore', env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' } }
  )
}

test.beforeAll(() => setzeBetreiber(1))
// Übrige Specs sehen den Admin wieder ohne Betriebsbereich
test.afterAll(() => setzeBetreiber(0))

test('Teams: Aktionen im Menü, Löschen mit App-Dialog', async ({ page, request }) => {
  const name = unique('Testteam')
  const res = await request.post('/api/betrieb/mandanten', { data: { name } })
  expect(res.status(), await res.text()).toBe(201)

  let browserDialog = false
  page.on('dialog', (d) => {
    browserDialog = true
    void d.dismiss()
  })

  await gotoHydrated(page, '/betrieb')
  const zeile = page.locator('div', { has: page.getByText(name, { exact: true }) }).filter({
    has: page.getByRole('button', { name: `Weitere Aktionen für ${name}` }),
  }).last()
  // Keine einzelnen Buttons mehr in der Zeile
  await expect(zeile.getByRole('button', { name: 'Umbenennen' })).toHaveCount(0)

  await page.getByRole('button', { name: `Weitere Aktionen für ${name}` }).click()
  for (const eintrag of ['Inhaber einladen', 'Umbenennen', 'Lizenz bearbeiten', 'Speicher ermitteln', 'Sperren', 'Löschen …']) {
    await expect(page.getByRole('menuitem', { name: eintrag })).toBeVisible()
  }
  await page.getByRole('menuitem', { name: 'Löschen …' }).click()

  const dialog = page.getByRole('dialog', { name: 'Team löschen' })
  await expect(dialog.getByText(`Team „${name}“ zur Löschung vormerken?`, { exact: false })).toBeVisible()
  await dialog.getByRole('button', { name: 'Team löschen' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('wird ab', { exact: false }).first()).toBeVisible()
  expect(browserDialog).toBe(false)

  // Zurücknehmen über das Menü
  await page.getByRole('button', { name: `Weitere Aktionen für ${name}` }).click()
  await page.getByRole('menuitem', { name: 'Löschung zurücknehmen' }).click()
  await expect(page.getByRole('menuitem', { name: 'Entsperren' })).toHaveCount(0)
})

/** Übersicht und Detailseite (#502): anlegen über den Button, suchen, Detail öffnen, umbenennen */
test('Teams: anlegen, suchen und auf der Detailseite verwalten', async ({ page }) => {
  const name = unique('Suchteam')
  await gotoHydrated(page, '/betrieb')
  await expect(page.getByLabel('Name des Teams')).toHaveCount(0)
  await page.getByRole('button', { name: 'Neues Team' }).click()
  const anlegen = page.getByRole('dialog', { name: 'Neues Team' })
  await anlegen.getByLabel('Name des Teams').fill(name)
  await anlegen.getByRole('button', { name: 'Anlegen' }).click()

  // Danach direkt die Detailseite mit den wichtigsten Funktionen
  await page.waitForURL(/\/betrieb\/teams\//)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  for (const aktion of ['Inhaber einladen', 'Lizenz bearbeiten', 'Umbenennen', 'Sperren', 'Löschen …']) {
    await expect(page.getByRole('button', { name: aktion })).toBeVisible()
  }

  await page.getByRole('link', { name: 'Zurück zu den Teams' }).click()
  const suche = page.getByRole('searchbox', { name: 'Team oder E-Mail suchen' })
  // Der E2E-Admin gehört zum Bestandsteam, nicht zum neuen
  await suche.fill(ADMIN.email)
  await expect(page.getByText(ADMIN.email, { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
  await suche.fill('gibt-es-nicht@example.test')
  await expect(page.getByText('Kein Team gefunden', { exact: false })).toBeVisible()
  await suche.fill(name.toUpperCase())
  await page.getByRole('link', { name, exact: true }).click()

  await page.getByRole('button', { name: 'Umbenennen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Umbenennen' })
  await dialog.getByLabel('Name des Teams').fill(`${name} neu`)
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `${name} neu` })).toBeVisible()
})

/**
 * Onboarding (#256): Der eingeladene Inhaber eines neuen Teams bekommt beim ersten Start die
 * Starter-Ausrüstung angeboten und übernimmt sie; danach erscheint das Angebot nicht mehr.
 */
test('Neues Team: Inhaber übernimmt Starter-Ausrüstung', async ({ request, browser, baseURL }) => {
  const res = await request.post('/api/betrieb/mandanten', { data: { name: unique('Onboarding') } })
  expect(res.status(), await res.text()).toBe(201)
  const team = ((await res.json()) as { data: { id: string } }).data
  const einladung = await request.post(`/api/betrieb/mandanten/${team.id}/inhaber`, { data: { name: 'Olga' } })
  expect(einladung.status(), await einladung.text()).toBe(200)
  const link = ((await einladung.json()) as { data: { link: string } }).data.link

  const kontext = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  const page = await kontext.newPage()
  try {
    await page.goto(new URL(link).pathname)
    await page.getByLabel('E-Mail').fill(`olga-${Date.now().toString(36)}@example.test`)
    await page.getByLabel('Passwort', { exact: true }).fill('olga-passwort-123')
    await page.getByLabel('Passwort bestätigen').fill('olga-passwort-123')
    await page.getByRole('button', { name: 'Konto erstellen und anmelden' }).click()

    const dialog = page.getByRole('dialog', { name: 'Willkommen – womit seid ihr unterwegs?' })
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    await dialog.getByRole('button', { name: 'Zelt' }).click()
    await dialog.getByRole('button', { name: /^Grob/ }).click()
    await dialog.getByRole('button', { name: 'Ausrüstung übernehmen' }).click()

    await page.waitForURL(/\/ausruestung/)
    await expect(page.getByText('Schlafsack').first()).toBeVisible({ timeout: 15_000 })
    const me = (await (await page.request.get('/api/auth/me')).json()) as { user: { onboarding_offen: boolean } }
    expect(me.user.onboarding_offen).toBe(false)
  } finally {
    await kontext.close()
  }
})

/** Passwort zurücksetzen (#535): Ohne Mailversand gibt der Betreiber den Link weiter; er gilt nur einmal */
test('Betreiber löst Link zum Zurücksetzen aus, Mitglied setzt neues Passwort', async ({ page, request, browser, baseURL }) => {
  const res = await request.post('/api/betrieb/mandanten', { data: { name: unique('Passwortteam') } })
  expect(res.status(), await res.text()).toBe(201)
  const team = ((await res.json()) as { data: { id: string } }).data
  const einladung = await request.post(`/api/betrieb/mandanten/${team.id}/inhaber`, { data: { name: 'Pia' } })
  const token = new URL(((await einladung.json()) as { data: { link: string } }).data.link).pathname.split('/').pop()
  const email = `pia-${Date.now().toString(36)}@example.test`

  const kontext = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  try {
    const konto = await kontext.request.post('/api/auth/accept-invite', { data: { token, email, password: 'pia-passwort-123' } })
    expect(konto.status(), await konto.text()).toBe(200)

    await gotoHydrated(page, `/betrieb/teams/${team.id}`)
    await page.getByRole('button', { name: `Passwort von ${email} zurücksetzen` }).click()
    const dialog = page.getByRole('dialog', { name: 'Passwort zurücksetzen' })
    await dialog.getByRole('button', { name: 'Link auslösen' }).click()
    const link = await dialog.getByLabel('Link zum Weitergeben', { exact: false }).inputValue()

    const seite = await kontext.newPage()
    await seite.goto(link)
    await seite.getByLabel('Neues Passwort').fill('pia-neues-passwort')
    await seite.getByLabel('Passwort bestätigen').fill('pia-neues-passwort')
    await seite.getByRole('button', { name: 'Passwort speichern' }).click()
    await expect(seite.getByText('Das neue Passwort ist gespeichert.', { exact: false })).toBeVisible()
    // Bisherige Anmeldung ist beendet, das neue Passwort gilt
    expect((await kontext.request.get('/api/auth/me')).status()).toBe(401)
    const login = await kontext.request.post('/api/auth/login', { data: { email, password: 'pia-neues-passwort' } })
    expect(login.status(), await login.text()).toBe(200)

    // Zweites Öffnen: verständlicher Hinweis mit Weg zum neuen Link; ohne Mailversand steht dort der Administrator
    await seite.reload()
    await expect(seite.getByText('Dieser Link ist abgelaufen oder wurde schon benutzt.', { exact: false })).toBeVisible()
    await seite.getByRole('link', { name: 'Neuen Link anfordern' }).click()
    await expect(seite.getByText('wenden Sie sich an einen Administrator', { exact: false })).toBeVisible()

    await gotoHydrated(page, '/betrieb/protokoll')
    await expect(page.getByText(`für ${email}, als Link zum Weitergeben`)).toBeVisible()
  } finally {
    await kontext.close()
  }
})
