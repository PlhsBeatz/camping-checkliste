import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Profil „Alle“: Personen-Badges, offene Einträge in den Tabs, Hinweis auf den Abreisetag. */
test.use({ serviceWorkers: 'block' })

const bild = async (page: Page, name: string) => {
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.waitForTimeout(1300)
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png` })
  }
}

test('Packliste „Alle“: Badges haken ab, Tabs zählen mit, Abreisetag klappt auf', async ({ page, request }) => {
  type MitId = { data: { id: string } }
  type Eintrag = { was: string; mitreisende?: { mitreisender_id: string; gepackt: boolean }[] }
  const post = async (url: string, data: unknown) => (await apiJson<MitId>(request, 'POST', url, data)).data.id
  const gruppeId = await post('/api/mitreisenden-gruppen', { name: unique('Haushalt') })
  const [anna, ben] = [unique('Anna'), unique('Ben')]
  const annaId = await post('/api/mitreisende', { name: anna, gruppeId })
  const benId = await post('/api/mitreisende', { name: ben, gruppeId })
  const kategorie = async (titel: string) => {
    const name = unique(titel)
    const { id } = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: name })
    const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', { titel: `${titel} klein`, hauptkategorieId: id })
    return { name, id: kat.id }
  }
  const [kleidung, kueche, papiere] = [await kategorie('Kleidung'), await kategorie('Küche'), await kategorie('Papiere')]
  const vacationId = await post('/api/vacations', { titel: unique('Alle-Test'), startdatum: '2031-08-01', enddatum: '2031-08-08' })
  await apiJson(request, 'PUT', '/api/mitreisende', { vacationId, mitreisendeIds: [annaId, benId] })
  const temporaer = (was: string, kategorieId: string, mitreisende?: string[]) =>
    apiJson(request, 'POST', '/api/packing-items', { vacationId, temporary: true, was, kategorieId, mitreisende })
  await temporaer('Pullover', kleidung.id, [annaId, benId])
  await temporaer('Lesebrille', kleidung.id, [annaId])
  await temporaer('Topf', kueche.id)
  const amAbreisetag = async (was: string, kategorieId: string, mitreisende?: string[]) => {
    const gegenstandId = await post('/api/equipment-items', {
      was: unique(was),
      kategorie_id: kategorieId,
      einzelgewicht: 1,
      standard_anzahl: 1,
      status: 'Normal',
      erst_abreisetag_gepackt: true,
      mitreisenden_typ: mitreisende ? 'ausgewaehlte' : 'pauschal',
    })
    await apiJson(request, 'POST', '/api/packing-items', { vacationId, gegenstandId, anzahl: 1, mitreisende })
  }
  await amAbreisetag('Schlafanzug', kleidung.id, [annaId, benId])
  await amAbreisetag('Hausschuhe', kleidung.id, [benId])
  await amAbreisetag('Geldbeutel', papiere.id)

  await gotoHydrated(page, `/packliste?vacation=${vacationId}`)
  const tab = (k: { name: string }) => page.getByRole('tab', { name: new RegExp(k.name, 'i') })
  // Vorgewählt ist ein Tab mit Einträgen, nicht der mit dem bloßen Abreisetag-Hinweis
  await expect(tab(papiere)).toHaveAttribute('aria-selected', 'false', { timeout: 60_000 })
  await tab(kleidung).click()
  const gepacktes = page.getByRole('region', { name: 'Ansicht' })
  await gepacktes.getByRole('button', { name: 'Anzeigen' }).last().click()
  await expect(tab(kleidung)).toContainText('2 offen')
  await expect(tab(kueche)).toContainText('1 offen')
  await expect(tab(papiere)).not.toContainText('offen')
  const badge = (was: string, name: string) => page.getByRole('button', { name: new RegExp(`^${was}, ${name}`) })
  await bild(page, 'alle-pc')

  // Badge hakt nur diese Person ab; der Eintrag bleibt offen, bis alle gepackt haben
  await badge('Pullover', anna).click()
  await expect(badge('Pullover', anna)).toHaveAttribute('aria-pressed', 'true')
  await expect(badge('Pullover', ben)).toHaveAttribute('aria-pressed', 'false')
  await expect(tab(kleidung)).toContainText('2 offen')
  const gepackt = async () => {
    const res = await request.get(`/api/packing-items?vacationId=${vacationId}`)
    const pullover = ((await res.json()) as { data: Eintrag[] }).data.find((i) => i.was === 'Pullover')
    return pullover?.mitreisende?.filter((m) => m.gepackt).map((m) => m.mitreisender_id)
  }
  // Erster Aufruf: Der Dev-Server übersetzt die Route noch
  await expect.poll(gepackt, { timeout: 30_000 }).toEqual([annaId])
  await badge('Pullover', ben).click()
  await expect(tab(kleidung)).toContainText('1 offen')
  await badge('Pullover', ben).click()
  await expect(tab(kleidung)).toContainText('2 offen')
  await expect.poll(gepackt).toEqual([annaId])

  // Mehrfachauswahl: Der Tipp auf ein Badge wählt die Zeile, statt abzuhaken
  await badge('Lesebrille', anna).hover()
  await page.mouse.down()
  await expect(page.getByRole('button', { name: 'Auswahl beenden' })).toBeVisible()
  await page.mouse.up()
  await expect(page.getByText('1 Eintrag', { exact: true })).toBeVisible()
  await expect(badge('Lesebrille', anna)).toHaveAttribute('aria-pressed', 'false')
  await badge('Pullover', ben).click({ force: true })
  await expect(page.getByText('2 Einträge', { exact: true })).toBeVisible()
  await expect(badge('Pullover', ben)).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')

  // Hinweis: nur in Hauptkategorien mit solchen Einträgen
  const hinweis = page.getByRole('button', { name: /^Erst am Abreisetag/ })
  await expect(page.getByText(/Schlafanzug/)).toBeHidden()
  await expect(hinweis).toHaveText('Erst am Abreisetag2')
  await hinweis.click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Schlafanzug' })).toContainText(`${anna}, ${ben}`)
  await expect(page.getByRole('listitem').filter({ hasText: 'Hausschuhe' })).toContainText(ben)
  await bild(page, 'alle-pc-abreisetag')
  await tab(kueche).click()
  await expect(page.getByText('Topf')).toBeVisible()
  await expect(hinweis).toHaveCount(0)
  await tab(papiere).click()
  await expect(hinweis).toHaveText('Erst am Abreisetag1')
  await expect(page.getByRole('listitem').filter({ hasText: 'Geldbeutel' })).toContainText('für alle')

  // Die Zahl folgt dem Profil
  const profil = page.getByRole('region', { name: 'Packprofil' })
  await profil.getByRole('button', { name: new RegExp(anna) }).click()
  await expect(tab(kleidung)).toContainText('1 offen')
  await tab(kleidung).click()
  await expect(hinweis).toHaveText('Erst am Abreisetag1')
  await expect(page.locator('[data-personen-badges]')).toHaveCount(0)
  await profil.getByRole('button', { name: /^Alle/ }).click()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(badge('Pullover', anna)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  // Auch kein innerer Bereich ragt über den Rand – sonst verschiebt ein Tipp auf einen Tab die ganze Seite.
  // Mit Wiederholung: Nach dem Verkleinern gleitet der Rand der Navigation noch hinaus.
  const seitlichVerschiebbar = () =>
    page.evaluate(() => {
      const gefunden: string[] = []
      for (let e = document.querySelector('[role="tablist"]')!.parentElement!.parentElement; e; e = e.parentElement) {
        e.scrollLeft = 50
        if (e.scrollLeft > 0) gefunden.push(e.className)
        e.scrollLeft = 0
      }
      return gefunden
    })
  await expect.poll(seitlichVerschiebbar).toEqual([])
  // Titel, Checkbox und Menü stehen auf einer Linie; ohne Text darunter ist der Titel in der Karte mittig
  const mitte = async (l: ReturnType<Page['locator']>) => {
    const b = (await l.boundingBox())!
    return b.y + b.height / 2
  }
  const pullover = page.locator('[data-packing-item-id]', { hasText: 'Pullover' })
  // Mit Wiederholung: Solange die Navigation hinausgleitet, rückt die Zeile zwischen den Messungen nach.
  await expect(async () => {
    const titelMitte = await mitte(pullover.locator('label'))
    expect(Math.abs((await mitte(pullover.getByRole('checkbox'))) - titelMitte)).toBeLessThanOrEqual(1)
    expect(Math.abs((await mitte(pullover.getByRole('button', { name: 'Weitere Aktionen' }))) - titelMitte)).toBeLessThanOrEqual(1)
  }).toPass({ timeout: 10_000 })
  await bild(page, 'alle-handy')
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await bild(page, 'alle-handy-dunkel')
  }

  // Gepacktes ausgeblendet: Erst das letzte Badge lässt die Zeile verschwinden, mit Rückgängig
  await page.setViewportSize({ width: 1280, height: 900 })
  await gepacktes.getByRole('button', { name: 'Ausblenden' }).last().click()
  // Das Zusammenklappen dauert nur 400 ms – mitschreiben statt im richtigen Moment nachsehen
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('[data-bewegung="zu"]')) document.body.dataset.testKlapptZu = 'ja'
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-bewegung'] })
  })
  await badge('Pullover', ben).click()
  await expect(page.locator('body[data-test-klappt-zu]')).toHaveCount(1)
  await expect(badge('Pullover', ben)).toHaveCount(0)
  await expect(page.locator('[data-restzeit]')).toHaveCount(1)
  await page.getByRole('button', { name: /Rückgängig/ }).click()
  await expect(badge('Pullover', ben)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('[data-erfolgsmeldung]')).toHaveCount(0)
  // Ein Filterwechsel blendet ohne Zusammenklappen um
  await gepacktes.getByRole('button', { name: 'Anzeigen' }).last().click()
  await expect(page.locator('[data-bewegung]')).toHaveCount(0)
})
