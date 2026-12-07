import { expect, test } from '@playwright/test'
import { ADMIN, gotoHydrated } from './helpers'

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

  const get = (await (await request.get(URL)).json()).data
  expect(get.absender).toEqual(['buchung@platz.de', '@anbieter.de'])
  // Konto-Adressen (Inhaber/Admins) sind immer erlaubt
  expect(get.konten).toContain(ADMIN.email)
  expect(get.verworfen).toBeNull()
  expect((await request.delete(URL)).status()).toBe(200)

  await gotoHydrated(page, '/einstellungen/integrationen')
  const feld = page.getByLabel('Zusätzlich erlaubt (eine Angabe pro Zeile)')
  await expect(feld).toHaveValue('buchung@platz.de\n@anbieter.de')

  await expect(page.getByRole('list', { name: 'Immer erlaubt', exact: false }).getByText(ADMIN.email)).toBeVisible()
  await expect(page.getByText('Bisher keine Mails verworfen.')).toBeVisible()

  // Über die Oberfläche leeren
  await feld.fill('')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible()
  expect((await (await request.get(URL)).json()).data.absender).toEqual([])
  expect(errors).toEqual([])
})
