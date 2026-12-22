import { expect, test } from '@playwright/test'
import { gotoHydrated } from './helpers'

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

test('Google-Fotos, die nicht laden, werden erklärt und nicht zum Übernehmen angeboten (#472)', async ({ page }, info) => {
  // Kein echter Google-Aufruf: ohne Maps-Skript bietet der Dialog direkt den Link-Import an
  await page.route('https://maps.googleapis.com/**', (r) => r.abort())
  // Ohne GOOGLE_MAPS_API_KEY (wie in der CI) gilt das Modul Google-Dienste als aus – für den Test einschalten
  await page.route('**/api/auth/me', async (r) => {
    const antwort = await r.fetch()
    const json = (await antwort.json()) as { user: { module: string[] } }
    json.user.module = [...new Set([...json.user.module, 'google_dienste'])]
    await r.fulfill({ response: antwort, json })
  })
  await page.route('**/api/campingplaetze/research-preview**', (r) => r.fulfill({ status: 503, body: '' }))
  await page.route('**/api/google-place-from-link', (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          resolve: { address: 'Seeweg 1', lat: 47, lng: 11, ort: 'Seeort', bundesland: null, land: 'DE', placeName: 'Seeblick' },
          photos: [{ name: 'places/x/photos/gut' }, { name: 'places/x/photos/defekt' }],
        },
      },
    })
  )
  await page.route('**/api/places-photo?**', (r) =>
    r.request().url().includes('defekt')
      ? r.fulfill({ status: 502, json: { success: false, code: 'upstream', error: 'Google Places Foto: 403' } })
      : r.fulfill({ contentType: 'image/png', body: PIXEL })
  )

  await gotoHydrated(page, '/campingplaetze')
  await page.getByRole('button', { name: 'Campingplatz hinzufügen' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /Google.*Link/i }).click()
  const link = dialog.getByPlaceholder('https://maps.app.goo.gl/...')
  await link.fill('https://maps.app.goo.gl/test')
  await link.press('Enter')

  const uebernehmen = dialog.getByRole('button', { name: 'Hinzufügen', exact: true })
  await expect(uebernehmen).toHaveCount(2)
  await uebernehmen.last().scrollIntoViewIfNeeded()
  await expect(dialog.getByText('Google liefert gerade nicht alle Bilder.', { exact: false })).toBeVisible()
  await expect(uebernehmen.first()).toBeEnabled()
  await expect(uebernehmen.last()).toBeDisabled()
  await page.screenshot({ path: info.outputPath('google-fotos.png') })
})
