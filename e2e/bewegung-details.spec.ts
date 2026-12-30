import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Pack-Status-Reserve, Mehrfachauswahl und FAB-Menü bewegen sich nur, wenn etwas passiert ist. */
test.use({ serviceWorkers: 'block' })

/** Sammelt die Namen aller CSS-Animationen, die auf der Seite starten */
const sammleAnimationen = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { animationen: string[] }
    w.animationen = []
    document.addEventListener('animationstart', (e) => w.animationen.push(e.animationName), true)
  })
const animationen = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { animationen: string[] }).animationen])
const leeren = (page: Page) =>
  page.evaluate(() => void (window as unknown as { animationen: string[] }).animationen.splice(0))

test('Pack-Status: Reserve rollt, grün leuchtet nur die Änderung eines anderen Geräts', async ({ page, request }) => {
  const post = async (url: string, data: unknown) =>
    (await apiJson<{ data: { id: string } }>(request, 'POST', url, data)).data.id
  const gruppeId = await post('/api/mitreisenden-gruppen', { name: unique('Haushalt'), urlaubStandardMitnehmen: true })
  const name = unique('Rollwagen')
  const wagen = await post('/api/transport-vehicles', {
    name, gruppeId, fahrzeugtyp: 'wohnwagen', eigengewicht: 1200, zulGesamtgewicht: 1500,
  })
  const vacationId = await post('/api/vacations', {
    titel: unique('Rolltest'), startdatum: '2032-07-01', enddatum: '2032-07-08',
  })
  await apiJson(request, 'PUT', '/api/vacations/transports', { vacationId, transportIds: [wagen] })
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('Rollen') })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('Rollen klein'), hauptkategorieId: hk.id,
  })
  const eintrag = async (was: string, einzelgewicht?: number) => {
    const gegenstandId = await post('/api/equipment-items', {
      was, kategorie_id: kat.id, status: 'Normal', standard_anzahl: 1, mitreisenden_typ: 'pauschal',
      ...(einzelgewicht ? { einzelgewicht } : {}),
    })
    await apiJson(request, 'POST', '/api/packing-items', { vacationId, gegenstandId, anzahl: 1, transportId: wagen })
  }
  await eintrag('Rollzelt', 100)
  await eintrag('Rollkette')

  const sockets: WebSocketRoute[] = []
  await page.routeWebSocket(/\/api\/packing-sync\/ws/, (ws) => void sockets.push(ws))
  await sammleAnimationen(page)
  await gotoHydrated(page, `/pack-status?vacation=${vacationId}`)
  const karte = page.getByRole('region', { name, exact: true })
  await expect(karte).toContainText('200 kg', { timeout: 60_000 })
  // Beim Laden steht die Zahl still
  expect(await animationen(page)).not.toContain('zahl-rein')

  // Eigene Änderung: rollt, leuchtet nicht
  const offen = page.getByRole('region', { name: 'Einträge ohne Gewicht', exact: true })
  await offen.getByRole('button', { name: /Rollkette/ }).click()
  await offen.getByLabel('Gewicht (Stück)').fill('3')
  await offen.getByRole('button', { name: 'Speichern' }).click()
  await expect(karte).toContainText('197 kg')
  await expect.poll(() => animationen(page)).toContain('zahl-rein')
  expect(await animationen(page)).not.toContain('pack-item-update')
  await expect(karte.locator('[data-fremd-geaendert]')).toHaveCount(0)

  // Änderung eines anderen Geräts: rollt und leuchtet. Die Uhr überspringt die Abrufpause.
  await eintrag('Rollkiste', 50)
  await leeren(page)
  await page.clock.setFixedTime(new Date(Date.now() + 120_000))
  await expect.poll(() => sockets.length).toBeGreaterThan(0)
  for (const ws of sockets) ws.send(JSON.stringify({ type: 'packing-list-changed' }))
  await expect(karte).toContainText('147 kg')
  await expect.poll(() => animationen(page)).toContain('pack-item-update')
  expect(await animationen(page)).toContain('zahl-rein')
})

test('Mehrfachauswahl: Leiste gleitet herein, der Haken wird gezeichnet', async ({ page, request }) => {
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('Auswahl') })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('Auswahl klein'), hauptkategorieId: hk.id,
  })
  const was = unique('Auswahlteil')
  const { data } = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/equipment-items', {
    was, kategorie_id: kat.id, status: 'Normal', standard_anzahl: 1, mitreisenden_typ: 'alle',
  })
  try {
    await sammleAnimationen(page)
    await gotoHydrated(page, '/ausruestung')
    await page.getByPlaceholder(/such/i).fill(was)
    await expect(page.locator('div.group', { hasText: was }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'Mehrere auswählen' }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    const leiste = page.locator('.slide-in-from-bottom, .motion-safe\\:slide-in-from-bottom').first()
    await expect(leiste).toBeVisible()
    await expect(leiste).toHaveCSS('animation-name', 'enter')
    await expect(leiste).toHaveCSS('animation-duration', '0.2s')

    await leeren(page)
    const knopf = page.getByRole('button', { name: `${was} auswählen`, exact: true })
    await knopf.click()
    await expect(knopf).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => animationen(page)).toContain('haken-zeichnen')
  } finally {
    await apiJson(request, 'POST', '/api/equipment-items/batch-delete', {
      itemIds: [data.id], loeschungId: crypto.randomUUID(),
    })
  }
})

test('FAB-Menü: Plus dreht sich zum X, der Hintergrund blendet ein', async ({ page }) => {
  await sammleAnimationen(page)
  await gotoHydrated(page, '/einstellungen/kategorien')
  const fab = page.locator('button[aria-haspopup="menu"][aria-expanded].h-14')
  await expect(fab.locator('svg')).toHaveCSS('transform', 'none')
  await fab.click()
  await expect(page.getByRole('button', { name: 'Menü schließen' })).toBeVisible()
  // 45° = matrix(0.707…, 0.707…, …)
  await expect(fab.locator('svg')).toHaveCSS('transform', /^matrix\(0\.7071\d*, 0\.7071/)
  expect(await animationen(page)).toContain('enter')
  await fab.click()
  await expect(fab.locator('svg')).toHaveCSS('transform', /none|matrix\(1, 0, 0, 1/)
})
