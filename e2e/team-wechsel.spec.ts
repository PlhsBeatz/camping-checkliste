import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { ADMIN, gotoHydrated } from './helpers'

/**
 * #405: Teamwechsler – sichtbar erst mit zweitem Team, Wechsel lädt die App im neuen Team
 * (eigene Daten), zurück ins Bestands-Team. Das zweite Team entsteht direkt in der E2E-D1.
 */
const TEAM_B = 'e2e-team-b'
const BESTAND = 'mandant_bestand'

function sql(command: string): void {
  execFileSync(
    process.execPath,
    [join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'd1', 'execute', 'camping-db-e2e', '--local', '--env', 'e2e', '--command', command],
    { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' } }
  )
}

test.afterAll(() => {
  sql(`DELETE FROM mandant_mitglieder WHERE mandant_id = '${TEAM_B}'; DELETE FROM mandanten WHERE id = '${TEAM_B}'; UPDATE users SET letzter_mandant_id = NULL`)
})

test('Teamwechsel: zweites Team auswählen und zurück', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  // Mit nur einem Team kein Wechsler
  await gotoHydrated(page, '/urlaube')
  await expect(page.getByRole('button', { name: /^Team: / })).toHaveCount(0)

  sql(`INSERT INTO mandanten (id, name, onboarding_erledigt_am) VALUES ('${TEAM_B}', 'Zweites Team', datetime('now'));
       INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle)
         SELECT id, '${TEAM_B}', 'admin' FROM users WHERE email = '${ADMIN.email}'`)

  await gotoHydrated(page, '/urlaube')
  await page.getByRole('button', { name: /^Team: / }).click()
  const dialog = page.getByRole('dialog', { name: 'Team wechseln' })
  await expect(dialog.getByText('Aktiv', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: /Zweites Team/ }).click()

  // App lädt im neuen Team neu – eigene, leere Daten
  await page.waitForURL((url) => url.pathname === '/')
  await expect(page.getByRole('button', { name: /^Team: / })).toContainText('Zweites Team')
  const me = await (await page.request.get('/api/auth/me')).json()
  expect(me.user.mandant.id).toBe(TEAM_B)
  expect(me.user.teams.map((t: { id: string }) => t.id).sort()).toEqual([TEAM_B, BESTAND].sort())
  const urlaube = await (await page.request.get('/api/vacations')).json()
  expect(urlaube.data).toEqual([])

  // Zurück ins Bestands-Team
  await page.getByRole('button', { name: /^Team: / }).click()
  await page.getByRole('dialog', { name: 'Team wechseln' }).getByRole('button', { name: /Mein Team/ }).click()
  await page.waitForURL((url) => url.pathname === '/')
  await expect(page.getByRole('button', { name: /^Team: / })).not.toContainText('Zweites Team')
  expect((await (await page.request.get('/api/auth/me')).json()).user.mandant.id).toBe(BESTAND)
  expect(errors).toEqual([])
})
