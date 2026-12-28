import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

interface Gegenstand {
  id: string
  was: string
  kategorie_id: string
  einzelgewicht: number | null
  details: string | null
  is_standard: boolean
  standard_anzahl: number
}

/** Zwei Kategorien, `anzahl` Gegenstände mit unterschiedlichem Gewicht in der ersten */
async function legeAn(page: Page, anzahl: number) {
  const { id: haupt } = await apiJson<{ id: string }>(page.request, 'POST', '/api/main-categories', {
    titel: unique('Mehrfach'),
  })
  const alt = unique('Sonstiges')
  const neu = unique('Küche')
  const { id: altId } = await apiJson<{ id: string }>(page.request, 'POST', '/api/categories', {
    titel: alt,
    hauptkategorieId: haupt,
  })
  const { id: neuId } = await apiJson<{ id: string }>(page.request, 'POST', '/api/categories', {
    titel: neu,
    hauptkategorieId: haupt,
  })
  const suche = unique('Mehrfachteil')
  const namen = Array.from({ length: anzahl }, (_, i) => `${suche} Nr${String(i + 1).padStart(2, '0')}`)
  for (const [i, was] of namen.entries()) {
    await apiJson(page.request, 'POST', '/api/equipment-items', {
      was,
      kategorie_id: altId,
      einzelgewicht: i + 1,
      details: `Detail ${i + 1}`,
      is_standard: i % 2 === 0,
      standard_anzahl: i + 1,
      status: 'Normal',
      mitreisenden_typ: 'alle',
    })
  }
  return { alt, neu, altId, neuId, suche, namen }
}

/** Testdaten wieder weg – andere Specs suchen ihre Zeilen in der ungefilterten, virtualisierten Tabelle */
test.afterEach(async ({ page }) => {
  const itemIds = (await lade(page, 'Mehrfachteil')).map((i) => i.id)
  if (itemIds.length === 0) return
  await apiJson(page.request, 'POST', '/api/equipment-items/batch-delete', {
    itemIds,
    loeschungId: crypto.randomUUID(),
  })
})

async function lade(page: Page, suche: string): Promise<Gegenstand[]> {
  const res = await page.request.get(`/api/equipment-items?_=${Date.now()}`)
  const json = (await res.json()) as { data: Gegenstand[] }
  return json.data.filter((i) => i.was.startsWith(suche)).sort((a, b) => a.was.localeCompare(b.was))
}

const zeile = (page: Page, was: string) => page.locator('div.group', { hasText: was })
const knopf = (page: Page, was: string) => page.getByRole('button', { name: `${was} auswählen`, exact: true })

async function oeffneGefiltert(page: Page, suche: string) {
  await gotoHydrated(page, '/ausruestung')
  await page.getByPlaceholder(/such/i).fill(suche)
  await expect(zeile(page, suche).first()).toBeVisible()
}

async function starteUeberKopfmenue(page: Page) {
  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).first().click()
  await page.getByRole('menuitem', { name: 'Mehrere auswählen' }).click()
  // Solange das Menü ausblendet, gehört Escape noch ihm
  await expect(page.getByRole('menu')).toHaveCount(0)
}

async function bild(page: Page, name: string) {
  if (!process.env.E2E_SCREENSHOT_DIR) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png` })
}

test('Mehrere auswählen und nur die Kategorie ändern', async ({ page }) => {
  const { neu, altId, neuId, suche, namen } = await legeAn(page, 3)
  const vorher = await lade(page, suche)
  await oeffneGefiltert(page, suche)

  // Start über das Zeilenmenü: Gegenstand ist gleich ausgewählt, der Fokus steht auf seinem Knopf
  await zeile(page, namen[0]!).getByText(namen[0]!, { exact: true }).hover()
  await zeile(page, namen[0]!).getByTestId('zeilenmenue-links').click()
  await page.getByRole('menuitem', { name: 'Auswählen' }).click()
  await expect(knopf(page, namen[0]!)).toHaveAttribute('aria-pressed', 'true')
  await expect(knopf(page, namen[0]!)).toBeFocused()
  await expect(page.getByText('1 Eintrag', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Neuen Gegenstand hinzufügen' })).toBeHidden()

  // Klick auf die Zeile schaltet um
  await zeile(page, namen[1]!).getByText(namen[1]!, { exact: true }).click()
  await expect(page.getByText('2 Einträge', { exact: true })).toBeVisible()
  await bild(page, 'pc-auswahl')

  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: '2 Gegenstände bearbeiten' })).toBeVisible()
  const uebernehmen = dialog.getByRole('button', { name: 'Änderungen übernehmen' })
  await expect(uebernehmen).toBeDisabled()

  // Escape im Dialog schließt nur den Dialog
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByText('2 Einträge', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Kategorie ändern' }).click()
  await dialog.getByRole('combobox', { name: 'Kategorie' }).click()
  await page.getByRole('option', { name: neu }).click()
  await bild(page, 'pc-dialog')
  await uebernehmen.click()
  await expect(page.getByText('2 Gegenstände geändert')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Auswahl beenden' })).toBeHidden()

  const nachher = await lade(page, suche)
  expect(nachher.map((i) => i.kategorie_id)).toEqual([neuId, neuId, altId])
  const uebrige = (i: Gegenstand) => [i.was, i.einzelgewicht, i.details, i.is_standard, i.standard_anzahl]
  expect(nachher.map(uebrige)).toEqual(vorher.map(uebrige))
})

test('Viele löschen: Haken und Anzahl nötig, Rückgängig holt alles zurück', async ({ page }) => {
  const { alt, suche } = await legeAn(page, 10)
  const vorher = await lade(page, suche)
  await oeffneGefiltert(page, suche)
  await starteUeberKopfmenue(page)

  const alle = page.getByRole('button', { name: `Alle in ${alt} auswählen` })
  await expect(alle).toHaveCount(1)
  await alle.click()
  await expect(alle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('10 Einträge', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).last().click()
  await page.getByRole('menuitem', { name: '10 Einträge löschen' }).click()
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'))
  await expect(dialog.getByText('10 Gegenstände löschen?')).toBeVisible()
  const loeschen = dialog.getByRole('button', { name: '10 löschen' })
  await expect(loeschen).toBeDisabled()
  await dialog.getByRole('checkbox').click()
  await expect(loeschen).toBeDisabled()
  await dialog.getByRole('textbox').fill('9')
  await expect(loeschen).toBeDisabled()
  await dialog.getByRole('textbox').fill('10')
  await bild(page, 'pc-loeschen')
  await loeschen.click()

  await expect(page.getByText('10 Gegenstände gelöscht')).toBeVisible()
  expect(await lade(page, suche)).toHaveLength(0)
  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(page.getByText('10 Gegenstände wiederhergestellt')).toBeVisible()
  expect(await lade(page, suche)).toEqual(vorher)
})

test('Per Filter ausgeblendete Gegenstände bleiben unberührt, Escape beendet die Auswahl', async ({ page }) => {
  const { suche, namen } = await legeAn(page, 3)
  await oeffneGefiltert(page, suche)
  await starteUeberKopfmenue(page)

  // Nur mit der Tastatur
  const alle = page.getByRole('button', { name: 'Alle angezeigten auswählen' })
  await alle.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('3 Einträge', { exact: true })).toBeVisible()
  await knopf(page, namen[2]!).focus()
  await page.keyboard.press('Space')
  await expect(alle).toHaveAttribute('aria-pressed', 'mixed')

  await page.getByPlaceholder(/such/i).fill(namen[0]!)
  await expect(page.getByText('· 1 ausgeblendet')).toBeVisible()
  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).last().click()
  await page.getByRole('menuitem', { name: '1 Eintrag löschen' }).click()
  await page.getByRole('button', { name: '1 löschen' }).click()
  await expect(page.getByText('1 Gegenstand gelöscht')).toBeVisible()
  expect((await lade(page, suche)).map((i) => i.was)).toEqual(namen.slice(1))

  await page.getByPlaceholder(/such/i).fill(suche)
  await starteUeberKopfmenue(page)
  await knopf(page, namen[1]!).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Auswahl beenden' })).toBeHidden()

  // Abwahl des letzten beendet die Auswahl ebenfalls
  await starteUeberKopfmenue(page)
  await knopf(page, namen[1]!).click()
  await knopf(page, namen[1]!).click()
  await expect(page.getByRole('button', { name: 'Auswahl beenden' })).toBeHidden()
})

test('Server lehnt fremde Kategorie, leere und unbekannte Änderungen ab', async ({ page }) => {
  const { suche } = await legeAn(page, 1)
  const vorher = await lade(page, suche)
  const itemIds = vorher.map((i) => i.id)
  for (const patch of [{ kategorie_id: 'gibt-es-nicht' }, {}, { was: 'Umbenannt' }]) {
    const res = await page.request.patch('/api/equipment-items/batch-update', { data: { itemIds, patch } })
    expect(res.status(), JSON.stringify(patch)).toBeGreaterThanOrEqual(400)
    expect(res.status()).toBeLessThan(500)
  }
  expect(await lade(page, suche)).toEqual(vorher)
})

test.describe('Smartphone', () => {
  test.use({ viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true })

  test('Langer Druck, Auswahl und Bearbeiten', async ({ page }) => {
    const { suche, namen } = await legeAn(page, 3)
    await oeffneGefiltert(page, suche)

    const name = zeile(page, namen[0]!).getByText(namen[0]!, { exact: true })
    const box = (await name.boundingBox())!
    const punkt = { clientX: box.x + 20, clientY: box.y + 8, pointerType: 'touch', pointerId: 1, bubbles: true }
    await name.dispatchEvent('pointerdown', punkt)
    const menue = page.getByRole('menuitem', { name: 'Auswählen' })
    await expect(menue).toBeVisible()
    await name.dispatchEvent('pointerup', punkt)
    await bild(page, 'phone-menue')
    await menue.tap()
    await expect(page.getByText('1 Eintrag', { exact: true })).toBeVisible()

    await zeile(page, namen[2]!).getByText(namen[2]!, { exact: true }).tap()
    await expect(page.getByText('2 Einträge', { exact: true })).toBeVisible()
    await bild(page, 'phone-auswahl')

    await page.getByRole('button', { name: 'Bearbeiten', exact: true }).tap()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('checkbox', { name: 'Status ändern' }).tap()
    await dialog.getByRole('combobox', { name: 'Status' }).tap()
    await page.getByRole('option', { name: 'Fest installiert' }).tap()
    // Fest installiert braucht ein Transportmittel – ohne lässt sich nichts übernehmen
    await expect(dialog.getByText(/hätten kein Transportmittel/)).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Änderungen übernehmen' })).toBeDisabled()
    await bild(page, 'phone-dialog')
  })
})

test.describe('Offline', () => {
  test('Auswahl offline: sofort sichtbar, nach dem Verbinden gespeichert', async ({ page, context }) => {
    // Verbindung bricht ab, bevor der Service Worker installiert ist: `ready` wird dann nie erfüllt
    await page.addInitScript(() => {
      Object.defineProperty(ServiceWorkerContainer.prototype, 'ready', { get: () => new Promise(() => {}) })
    })
    const { neu, neuId, suche, namen } = await legeAn(page, 2)
    await oeffneGefiltert(page, suche)
    await starteUeberKopfmenue(page)
    await page.getByRole('button', { name: 'Alle angezeigten auswählen' }).click()
    if (process.env.E2E_SCREENSHOT_DIR) {
      await page.evaluate(() => document.documentElement.classList.replace('light', 'dark') || document.documentElement.classList.add('dark'))
    }
    await bild(page, 'pc-dunkel')

    await context.setOffline(true)
    await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('checkbox', { name: 'Kategorie ändern' }).click()
    await dialog.getByRole('combobox', { name: 'Kategorie' }).click()
    await page.getByRole('option', { name: neu }).click()
    await bild(page, 'pc-dialog-dunkel')
    await dialog.getByRole('button', { name: 'Änderungen übernehmen' }).click()
    await expect(page.getByText(`${neu} (2)`).first()).toBeVisible()
    await expect(zeile(page, namen[1]!)).toBeVisible()

    await context.setOffline(false)
    await expect
      .poll(async () => (await lade(page, suche)).map((i) => i.kategorie_id), { timeout: 60_000 })
      .toEqual([neuId, neuId])
  })
})
