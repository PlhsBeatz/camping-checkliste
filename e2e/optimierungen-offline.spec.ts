import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Offline angelegte und geänderte Optimierungen stehen sofort da – und nach dem Abgleich genau einmal. */
test.use({ serviceWorkers: 'block' })

type Eintrag = { id: string; titel: string; status: string }

const amServer = async (request: APIRequestContext) => {
  const res = await request.get('/api/optimierungen')
  return ((await res.json()) as { data: Eintrag[] }).data
}
const kasten = (page: Page, titel: string) => page.getByRole('checkbox', { name: new RegExp(titel) })
const speichern = async (page: Page, knopf: string, titel: string) => {
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill(titel)
  await dialog.getByRole('button', { name: knopf, exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

test('Liste: offline angelegt, geändert und verworfen', async ({ page, context, request }) => {
  const alt = unique('Regal')
  const weg = unique('Vorhang')
  const fremd = unique('Markise')
  const neu = unique('Schlauch')
  await apiJson(request, 'POST', '/api/optimierungen', { titel: alt })
  await apiJson(request, 'POST', '/api/optimierungen', { titel: weg })
  const { id: fremdId } = await apiJson<{ id: string }>(request, 'POST', '/api/optimierungen', { titel: fremd })
  await gotoHydrated(page, '/tools/optimierungen')
  await expect(kasten(page, alt)).toBeVisible()
  await context.setOffline(true)

  await page.getByRole('button', { name: 'Neue Optimierung' }).click()
  await speichern(page, 'Anlegen', neu)
  await expect(kasten(page, neu)).toHaveCount(1)

  const menue = async (titel: string) => {
    await page.getByRole('listitem').filter({ has: kasten(page, titel) }).getByRole('button', { name: 'Aktionen' }).click()
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  }
  // Auch der noch nicht übertragene Eintrag lässt sich weiter bearbeiten
  await menue(neu)
  await speichern(page, 'Speichern', `${neu} kürzen`)
  await expect(kasten(page, `${neu} kürzen`)).toHaveCount(1)
  await menue(alt)
  await speichern(page, 'Speichern', `${alt} bauen`)
  await expect(kasten(page, `${alt} bauen`)).toHaveCount(1)
  await menue(weg)
  await page.getByRole('dialog').getByRole('button', { name: 'Verwerfen' }).click()
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).last().getByRole('button', { name: 'Verwerfen' }).click()
  await expect(kasten(page, weg)).toHaveCount(0)

  // Jemand anderes ändert inzwischen etwas: Nach dem Abgleich gilt der Stand des Servers
  await apiJson(request, 'PUT', `/api/optimierungen/${fremdId}`, { titel: `${fremd} flicken` })
  await context.setOffline(false)
  await expect(kasten(page, `${fremd} flicken`)).toBeVisible()
  await expect(kasten(page, neu)).toHaveCount(1)
  await expect(kasten(page, `${neu} kürzen`)).toHaveCount(1)
  await expect(kasten(page, alt)).toHaveCount(1)
  await expect(kasten(page, weg)).toHaveCount(0)

  const server = await amServer(request)
  expect(server.filter((o) => o.titel.startsWith(neu)).map((o) => o.titel)).toEqual([`${neu} kürzen`])
  expect(server.filter((o) => o.titel.startsWith(alt)).map((o) => o.titel)).toEqual([`${alt} bauen`])
  expect(server.find((o) => o.titel === weg)?.status).toBe('verworfen')

  await gotoHydrated(page, '/tools/optimierungen')
  await expect(kasten(page, neu)).toHaveCount(1)
})

test('Detailseite: offline geändert', async ({ page, context, request }) => {
  const titel = unique('Steckdose')
  const { id } = await apiJson<{ id: string }>(request, 'POST', '/api/optimierungen', { titel })
  await gotoHydrated(page, `/tools/optimierungen/${id}`)
  await expect(page.getByRole('heading', { name: titel })).toBeVisible()
  await context.setOffline(true)

  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  await speichern(page, 'Speichern', `${titel} nachrüsten`)
  await expect(page.getByRole('heading', { name: `${titel} nachrüsten` })).toBeVisible()

  await context.setOffline(false)
  await expect.poll(async () => (await amServer(request)).find((o) => o.id === id)?.titel).toBe(`${titel} nachrüsten`)
  await expect(page.getByRole('heading', { name: `${titel} nachrüsten` })).toHaveCount(1)
})
