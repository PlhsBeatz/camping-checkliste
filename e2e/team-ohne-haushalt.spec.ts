import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { ADMIN, gotoHydrated } from './helpers'

/**
 * #452: In einem Team ohne Haushalt wählt der Personen-Dialog keinen (fremden) Haushalt vor,
 * sondern bietet „Haushalt erstellen“ an. Das Team entsteht direkt in der E2E-D1.
 */
const TEAM = 'e2e-team-leer'

function sql(command: string): void {
  execFileSync(
    process.execPath,
    [join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'd1', 'execute', 'camping-db-e2e', '--local', '--env', 'e2e', '--command', command],
    { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' } }
  )
}

test.afterAll(() => {
  sql(`DELETE FROM mitreisende WHERE mandant_id = '${TEAM}'; DELETE FROM mitreisenden_gruppe WHERE mandant_id = '${TEAM}';
       DELETE FROM mandant_mitglieder WHERE mandant_id = '${TEAM}'; DELETE FROM mandanten WHERE id = '${TEAM}';
       UPDATE users SET letzter_mandant_id = NULL`)
})

test('Team ohne Haushalt: keine Vorauswahl, Haushalt erstellen, dann Person anlegen', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  sql(`INSERT INTO mandanten (id, name, onboarding_erledigt_am) VALUES ('${TEAM}', 'Leeres Team', datetime('now'));
       INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle)
         SELECT id, '${TEAM}', 'owner' FROM users WHERE email = '${ADMIN.email}'`)
  const wechsel = await page.request.post('/api/auth/team-wechseln', { data: { mandantId: TEAM } })
  expect(wechsel.status(), await wechsel.text()).toBe(200)

  await gotoHydrated(page, '/einstellungen/mitreisende')
  await page.getByRole('button', { name: 'Neue Person oder neuer Haushalt' }).click()
  await page.getByRole('menuitem', { name: 'Neue Person' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('In diesem Team gibt es noch keinen Haushalt.', { exact: false })).toBeVisible()
  await expect(dialog.getByRole('combobox')).toHaveCount(1) // nur Personentyp, kein Haushalt-Auswahlfeld
  await dialog.getByLabel('Name').fill('Erste Person')
  await expect(dialog.getByRole('button', { name: 'Erstellen', exact: true })).toBeDisabled()
  await page.screenshot({ path: 'test-results/team-ohne-haushalt-dialog.png' })

  await dialog.getByRole('button', { name: 'Haushalt erstellen' }).click()
  const haushalt = page.getByRole('dialog', { name: 'Neuer Haushalt' })
  await haushalt.getByLabel('Name').fill('Familie Leer')
  await haushalt.getByRole('button', { name: 'Haushalt erstellen' }).click()
  await expect(page.getByText('Familie Leer')).toBeVisible()

  await page.getByRole('button', { name: 'Neue Person oder neuer Haushalt' }).click()
  await page.getByRole('menuitem', { name: 'Neue Person' }).click()
  const person = page.getByRole('dialog')
  await expect(person.getByRole('combobox').first()).toContainText('Familie Leer')
  await person.getByLabel('Name').fill('Erste Person')
  await person.getByRole('button', { name: 'Erstellen', exact: true }).click()
  await expect(page.getByText('Erste Person')).toBeVisible()
  expect(errors).toEqual([])
})
