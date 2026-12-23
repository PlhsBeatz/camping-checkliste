import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

test('Zeilenmenü links überlagert bei Hover den Stern ohne Layout-Sprung (#476)', async ({ page }, info) => {
  // Schmales Fenster: Die Spalte mit dem Menü rechts liegt außerhalb des sichtbaren Bereichs
  await page.setViewportSize({ width: 1100, height: 800 })
  const mitStern = unique('Mit Stern')
  const ohneStern = unique('Ohne Stern')
  const { id: haupt } = await apiJson<{ id: string }>(page.request, 'POST', '/api/main-categories', {
    titel: unique('Tabelle'),
  })
  const { id: kategorie } = await apiJson<{ id: string }>(page.request, 'POST', '/api/categories', {
    titel: unique('Tabelle'),
    hauptkategorieId: haupt,
  })
  for (const was of [mitStern, ohneStern]) {
    await apiJson(page.request, 'POST', '/api/equipment-items', {
      was,
      is_standard: was === mitStern,
      kategorie_id: kategorie,
      standard_anzahl: 1,
      status: 'Normal',
      mitreisenden_typ: 'alle',
    })
  }

  await gotoHydrated(page, '/ausruestung')
  for (const was of [mitStern, ohneStern]) {
    const datei = was === mitStern ? 'mit-stern' : 'ohne-stern'
    const zeile = page.locator('div.group', { hasText: was })
    const name = zeile.getByText(was, { exact: true })
    const menue = zeile.getByTestId('zeilenmenue-links')
    const stern = zeile.locator('svg.lucide-star')
    // Das Menü rechts hat ggf. seitlich gescrollt – vor dem Messen zurück an den Anfang
    await name.scrollIntoViewIfNeeded()
    await page.mouse.move(0, 0)
    await expect(name).toBeVisible()
    await expect(menue).toBeHidden()
    if (was === mitStern) await expect(stern).toBeVisible()
    const vorher = { name: await name.boundingBox(), zeile: await zeile.boundingBox() }

    await name.hover()
    await expect(menue).toBeVisible()
    await expect(stern).toBeHidden()
    expect({ name: await name.boundingBox(), zeile: await zeile.boundingBox() }).toEqual(vorher)
    await page.screenshot({ path: info.outputPath(`${datei}.png`) })

    // Gleiche Einträge wie im Menü rechts
    await menue.click()
    const links = await page.getByRole('menuitem').allTextContents()
    expect(links).toContain('Bearbeiten')
    await page.screenshot({ path: info.outputPath(`${datei}-offen.png`) })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
    await zeile.getByRole('button', { name: `Weitere Aktionen für ${was}` }).last().click()
    expect(await page.getByRole('menuitem').allTextContents()).toEqual(links)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
  }

  const zeile = page.locator('div.group', { hasText: mitStern })
  await zeile.getByText(mitStern, { exact: true }).hover()
  await zeile.getByTestId('zeilenmenue-links').click()
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test.describe('Smartphone', () => {
  test.use({ viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true })

  test('Stern für Standard ist sichtbar (#505)', async ({ page }) => {
    const was = unique('Mit Stern')
    const { id: haupt } = await apiJson<{ id: string }>(page.request, 'POST', '/api/main-categories', {
      titel: unique('Tabelle'),
    })
    const { id: kategorie } = await apiJson<{ id: string }>(page.request, 'POST', '/api/categories', {
      titel: unique('Tabelle'),
      hauptkategorieId: haupt,
    })
    await apiJson(page.request, 'POST', '/api/equipment-items', {
      was,
      is_standard: true,
      kategorie_id: kategorie,
      standard_anzahl: 1,
      status: 'Normal',
      mitreisenden_typ: 'alle',
    })

    await gotoHydrated(page, '/ausruestung')
    const zeile = page.locator('div.group', { hasText: was })
    const stern = zeile.locator('svg.lucide-star')
    await expect(stern).toBeVisible()
    // Das unsichtbare Zeilenmenü darf dem Stern keinen Platz wegnehmen
    expect((await stern.boundingBox())!.width).toBe(16)
    await expect(zeile.getByTestId('zeilenmenue-links')).toBeHidden()
    if (process.env.E2E_SCREENSHOT_DIR) {
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/stern.png` })
    }
  })
})
