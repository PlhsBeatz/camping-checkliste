import { expect, test } from '@playwright/test'
import { gotoHydrated } from './helpers'

const URL = '/api/integrations/booking-mail-absender'

/** #353: erlaubte Absender des Buchungsmail-Imports */
test('Buchungsmail-Absender: Route und Einstellungskarte', async ({ page, request }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  const ok = await request.put(URL, { data: { absender: [' Buchung@Platz.DE ', '@anbieter.de', 'buchung@platz.de'] } })
  expect(ok.status()).toBe(200)
  expect((await ok.json()).data.absender).toEqual(['buchung@platz.de', '@anbieter.de'])

  const bad = await request.put(URL, { data: { absender: ['kein-absender'] } })
  expect(bad.status()).toBe(400)
  const badBody = await bad.json()
  expect(badBody.code).toBe('validation')
  expect(badBody.fields[0].path).toBe('absender.0')

  const get = await request.get(URL)
  expect((await get.json()).data.absender).toEqual(['buchung@platz.de', '@anbieter.de'])

  await gotoHydrated(page, '/einstellungen/integrationen')
  const feld = page.getByLabel('Absender (eine Angabe pro Zeile)')
  await expect(feld).toHaveValue('buchung@platz.de\n@anbieter.de')

  // Über die Oberfläche leeren → Hinweis, dass alles angenommen wird
  await feld.fill('')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByText('Gespeichert.')).toBeVisible()
  await expect(page.getByText('Keine Absender eingetragen', { exact: false })).toBeVisible()
  expect((await (await request.get(URL)).json()).data.absender).toEqual([])
  expect(errors).toEqual([])
})
