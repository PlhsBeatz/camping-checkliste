import { expect, test } from '@playwright/test'
import { gotoHydrated } from './helpers'

/** Gemeinsamer Seitenrahmen (#508): Titel 32 px neben der Navigation (280 px), höchstens 1280 px breit. */
const LINKS = 312
const RECHTS = LINKS + 1280

for (const url of ['/campingplaetze', '/tools/checklisten', '/einstellungen/kategorien']) {
  test(`Seitenrahmen: ${url}`, async ({ page }) => {
    await page.setViewportSize({ width: 2200, height: 900 })
    await gotoHydrated(page, url)
    const titel = page.locator('[data-page-header] h1')
    expect((await titel.boundingBox())!.x).toBe(LINKS)
    // Der runde Button steht neben dem Rahmen
    expect((await page.locator('[data-rahmenlos] button').last().boundingBox())!.x).toBe(RECHTS + 24)

    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })
}

test('Seitenrahmen: nur die Ausrüstungstabelle ist breiter', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 900 })
  await gotoHydrated(page, '/ausruestung')
  expect((await page.locator('[data-page-header] h1').boundingBox())!.x).toBe(LINKS)
  const suche = (await page.getByPlaceholder(/such/i).first().boundingBox())!
  expect(suche.x + suche.width).toBeLessThan(RECHTS)
  const tabelle = (await page.locator('[data-rahmenlos] [role="region"]').boundingBox())!
  expect(tabelle.x).toBe(LINKS)
  expect(tabelle.x + tabelle.width).toBe(2200 - 32)
})
