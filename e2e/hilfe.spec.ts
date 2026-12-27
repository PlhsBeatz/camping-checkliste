import { expect, test } from '@playwright/test'
import { gotoHydrated } from './helpers'

/** Handbuch in der App: Einstieg, Kapitel, Sprungziele, Bilder und Lesen ohne Netz. */
test.use({ serviceWorkers: 'block' })

const KAPITEL = ['packen', 'reise', 'am-platz', 'ausruestung-und-technik', 'einrichten']

test('Hilfe: Einstieg über die Einstellungen, Kapitel wechseln, zurück', async ({ page }) => {
  await gotoHydrated(page, '/einstellungen/infos')
  await page.getByRole('link', { name: 'Hilfe', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Hilfe' })).toBeVisible({ timeout: 60_000 })

  await page.getByRole('link', { name: 'Kinder packen mit' }).click()
  await expect(page).toHaveURL(/\/hilfe\/packen#kinder-packen-mit$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Packen' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Kinder packen mit' })).toBeInViewport()

  await page.getByRole('navigation', { name: 'Kapitel wechseln' }).getByRole('link', { name: /Reise und Fahrt/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Reise und Fahrt' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Packen' })).toBeVisible()
})

test('Hilfe: Knopf im Seitenkopf springt zum passenden Abschnitt', async ({ page }) => {
  await gotoHydrated(page, '/rastplaetze')
  await page.getByRole('link', { name: 'Hilfe zu diesem Bereich' }).click()
  const titel = page.getByRole('heading', { level: 2, name: 'Rastplätze merken' })
  await expect(titel).toBeInViewport({ timeout: 60_000 })
  // Nicht vom Seitenkopf verdeckt
  const kopf = await page.locator('[data-page-header]').boundingBox()
  const box = await titel.boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(kopf!.y + kopf!.height)
})

for (const breite of [375, 1440]) {
  test(`Hilfe: alle Kapitel mit Bildern, ohne Querscrollen (${breite} px)`, async ({ page }) => {
    const fehler: string[] = []
    page.on('pageerror', (e) => fehler.push(`${page.url()}: ${e.message}`))
    page.on('console', (m) => m.type() === 'error' && fehler.push(`${page.url()}: ${m.text()}`))
    await page.setViewportSize({ width: breite, height: 850 })
    await gotoHydrated(page, '/hilfe')
    for (const pfad of ['', ...KAPITEL.map((k) => `/${k}`)]) {
      if (pfad === '/packen') await page.locator('a[href="/hilfe/packen"]').first().click()
      else if (pfad) await page.getByRole('navigation', { name: 'Kapitel wechseln' }).getByRole('link', { name: /^Weiter/ }).click()
      await expect(page).toHaveURL(new RegExp(`/hilfe${pfad}$`))
      const bilder = page.locator('button[aria-label^="Bild vergrößern"] img')
      if (pfad) expect(await bilder.count()).toBeGreaterThan(0)
      for (const bild of await bilder.all()) {
        await bild.scrollIntoViewIfNeeded()
        await expect.poll(() => bild.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
      }
      const zuBreit = await page.evaluate(() =>
        [...document.querySelectorAll('[data-page-header] ~ *')].some((el) => el.scrollWidth > el.clientWidth + 1)
      )
      expect(zuBreit, pfad).toBe(false)
    }
    expect(fehler).toEqual([])

    await page.getByRole('button', { name: /^Bild vergrößern/ }).first().click()
    await expect(page.getByRole('dialog').locator('img')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
}

test('Hilfe: nach dem Öffnen ohne Netz lesbar, fehlende Bilder als Text', async ({ page, context }) => {
  await gotoHydrated(page, '/hilfe')
  await context.setOffline(true)
  for (const titel of ['Packen', 'Reise und Fahrt', 'Am Platz', 'Ausrüstung und Technik', 'Einrichten und gemeinsam nutzen']) {
    await page.getByRole('navigation', { name: 'Kapitel', exact: true }).getByRole('link', { name: titel }).click()
    await expect(page.getByRole('heading', { level: 1, name: titel })).toBeVisible()
    await expect(page.getByText('Bild ohne Netz nicht verfügbar').first()).toBeVisible()
    await page.getByRole('link', { name: 'Zur Übersicht der Hilfe' }).click()
  }
  await context.setOffline(false)
})

test('Hilfe: unbekanntes Kapitel gibt es nicht', async ({ page }) => {
  const antwort = await page.goto('/hilfe/gibt-es-nicht')
  expect(antwort?.status()).toBe(404)
})
