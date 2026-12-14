import { expect, test } from '@playwright/test'
import { gotoHydrated } from './helpers'

/** #352: Übersicht der API-Nutzung (nur Inhaber) */
test('API-Nutzung: Route und Einstellungsseite', async ({ page, request }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  const res = await request.get('/api/api-nutzung?monate=3')
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { success: boolean; data: unknown[] }
  expect(body.success).toBe(true)
  expect(Array.isArray(body.data)).toBe(true)

  const bad = await request.get('/api/api-nutzung?monate=0')
  expect(bad.status()).toBe(400)

  await gotoHydrated(page, '/einstellungen/api-nutzung')
  await expect(page.getByText('Aufrufe kostenpflichtiger Dienste in deinem Team je Monat', { exact: false })).toBeVisible()
  await expect(page.getByRole('status', { name: 'API-Nutzung wird geladen' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'API-Nutzung' }).first()).toBeVisible()
  expect(errors).toEqual([])
})
