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
