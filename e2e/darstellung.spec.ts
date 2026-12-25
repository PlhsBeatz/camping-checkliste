import { expect, test } from '@playwright/test'
import { gotoHydrated } from './helpers'

/** Einstellungen → Darstellung: beschriftete, gruppierte Einträge (#522). */
test.use({ serviceWorkers: 'block' })

test('Darstellung: Farbschema zeigt die Auswahl und bleibt nach dem Neuladen', async ({ page }) => {
  await gotoHydrated(page, '/einstellungen/darstellung')
  const farbschema = page
    .getByRole('region', { name: 'Erscheinungsbild' })
    .getByRole('radiogroup', { name: 'Farbschema' })
  const hell = farbschema.getByRole('radio', { name: 'Hell' })
  const dunkel = farbschema.getByRole('radio', { name: 'Dunkel' })
  await expect(hell).toBeChecked({ timeout: 60_000 })

  await dunkel.click()
  await expect(dunkel).toBeChecked()
  await expect(hell).not.toBeChecked()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(dunkel).toBeChecked({ timeout: 60_000 })

  // Pfeiltaste wechselt die Auswahl; „System“ folgt dem Gerät
  await page.emulateMedia({ colorScheme: 'light' })
  await dunkel.focus()
  await page.keyboard.press('ArrowRight', { delay: 50 })
  await expect(farbschema.getByRole('radio', { name: 'System' })).toBeChecked()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
})

test('Darstellung: Packhinweise bleiben nach dem Umschalten gespeichert', async ({ page }) => {
  await gotoHydrated(page, '/einstellungen/darstellung')
  const schalter = page
    .getByRole('region', { name: 'Urlaube' })
    .getByRole('switch', { name: 'Packhinweise zum Wetter' })
  await expect(schalter).toBeChecked({ timeout: 60_000 })
  await schalter.click()
  await page.reload()
  await expect(schalter).not.toBeChecked({ timeout: 60_000 })
})
