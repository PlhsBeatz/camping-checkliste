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
