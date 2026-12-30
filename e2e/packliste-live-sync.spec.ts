import { expect, test, type WebSocketRoute } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

test.use({ serviceWorkers: 'block' })

/**
 * Live-Sync (#554): Der WebSocket ist nachgestellt (im Dev-Server läuft kein Durable Object),
 * „das andere Gerät“ schreibt über die API bzw. schickt seine Nachricht direkt.
 */
test('Packliste: Änderungen anderer Geräte gehen nicht verloren', async ({ page, request }) => {
  type MitId = { data: { id: string } }
  const post = async (url: string, data: unknown) => (await apiJson<MitId>(request, 'POST', url, data)).data.id
  const { id: haupt } = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('Sync') })
  const { id: kategorieId } = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('Sync klein'),
    hauptkategorieId: haupt,
  })
  const vacationId = await post('/api/vacations', {
    titel: unique('Live-Sync'),
    startdatum: '2031-08-01',
    enddatum: '2031-08-08',
  })
  const neu = (was: string) =>
    apiJson(request, 'POST', '/api/packing-items', { vacationId, temporary: true, was, kategorieId })
  await neu('Eigenes')
  await neu('Fremdes')
  const liste = (await (await request.get(`/api/packing-items?vacationId=${vacationId}`)).json()) as {
    data: { id: string; was: string }[]
  }
  const idVon = (was: string) => liste.data.find((i) => i.was === was)!.id
  const fremdId = idVon('Fremdes')

  const sockets: WebSocketRoute[] = []
  await page.routeWebSocket(/\/api\/packing-sync\/ws/, (ws) => {
    sockets.push(ws)
  })
  let abrufe = 0
  page.on('request', (r) => {
    if (r.method() === 'GET' && r.url().includes('/api/packing-items?')) abrufe += 1
  })

  await gotoHydrated(page, `/packliste?vacation=${vacationId}`)
  await expect(page.getByText('Fremdes').first()).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => sockets.length).toBeGreaterThan(0)
  await expect(page.locator(`[id="item-${fremdId}"]`)).not.toBeChecked()

  // Eigenes Speichern festhalten, währenddessen hakt das andere Gerät ab
  let weiter = () => {}
  const gehalten = new Promise<void>((r) => (weiter = r))
  await page.route('**/api/packing-items', async (route) => {
    if (route.request().method() === 'PUT') await gehalten
    await route.continue()
  })
  const vorher = abrufe
  await page.locator(`[id="item-${idVon('Eigenes')}"]`).click()
  for (const ws of sockets) {
    ws.send(JSON.stringify({ type: 'packing-patch', patches: [{ op: 'item-gepackt', id: fremdId, gepackt: true }] }))
  }
  await page.waitForTimeout(1000)
  // Der eigene Haken leuchtet nicht auf, der vom anderen Gerät schon
  await expect(page.locator('[data-fremd]')).toHaveCount(0)
  weiter()
  await expect(page.locator(`[data-packing-item-id="${fremdId}"][data-fremd]`)).toHaveCount(1)
  await expect(page.getByText('Fremdes')).toBeHidden()
  expect(abrufe).toBe(vorher)

  // Verbindung bricht ab, das andere Gerät ergänzt etwas; nach dem Neuverbinden erscheint es
  const alt = sockets.splice(0)
  for (const ws of alt) await ws.close()
  await neu('Nachzügler')
  await expect(page.getByText('Nachzügler').first()).toBeVisible({ timeout: 20_000 })
  expect(abrufe).toBe(vorher + 1)
})
