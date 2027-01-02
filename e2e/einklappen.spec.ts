import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Erledigtes klappt zusammen, statt wegzuspringen – in allen Listen wie in der Packliste. */
test.use({ serviceWorkers: 'block' })

/** Merkt sich den Seitentext, sobald eine Zeile zusammenklappt; die Bewegung selbst dauert nur 400 ms */
const beobachteEinklappen = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { zugeklappt: { zeile: string; seite: string }[] }
    w.zugeklappt = []
    new MutationObserver((aenderungen) => {
      for (const { target } of aenderungen) {
        const el = target as HTMLElement
        if (el.dataset.bewegung !== 'zu') continue
        w.zugeklappt.push({ zeile: el.textContent ?? '', seite: document.body.innerText })
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-bewegung'] })
  })

const zugeklappt = (page: Page, text: string) =>
  page.evaluate(
    (gesucht) =>
      (window as unknown as { zugeklappt: { zeile: string; seite: string }[] }).zugeklappt.find((z) =>
        z.zeile.includes(gesucht)
      )?.seite ?? '',
    text
  )

test.beforeEach(({ page }) => beobachteEinklappen(page))

test('Checkliste: Kategorie und Liste bleiben, bis der letzte Eintrag eingeklappt ist', async ({ page, request }) => {
  type Id = { id: string }
  const { id } = await apiJson<Id>(request, 'POST', '/api/checklisten', { titel: unique('Abfahrt') })
  for (const [titel, text] of [['Innen', 'Fenster zu'], ['Vorzelt', 'Stützrad hoch']]) {
    const kat = await apiJson<Id>(request, 'POST', `/api/checklisten/${id}/kategorien`, { titel })
    await apiJson(request, 'POST', `/api/checklisten/${id}/eintraege`, { kategorieId: kat.id, text })
  }
  await gotoHydrated(page, `/tools/checklisten?id=${id}`)

  await page.getByRole('checkbox', { name: 'Fenster zu' }).click()
  await expect(page.getByRole('heading', { name: 'Innen' })).toHaveCount(0)
  expect(await zugeklappt(page, 'Fenster zu')).toMatch(/innen/i)

  await page.getByRole('checkbox', { name: 'Stützrad hoch' }).click()
  await expect(page.getByRole('heading', { name: 'Vorzelt' })).toHaveCount(0)
  expect(await zugeklappt(page, 'Stützrad hoch')).toMatch(/vorzelt/i)
  await page.getByRole('button', { name: /Rückgängig/ }).click()
  await expect(page.getByRole('checkbox', { name: 'Stützrad hoch' })).not.toBeChecked()
})

test('Optimierungen: Abgehaktes klappt ein, Rückgängig holt es zurück', async ({ page, request }) => {
  const titel = unique('Regal bauen')
  await apiJson(request, 'POST', '/api/optimierungen', { titel })
  await gotoHydrated(page, '/tools/optimierungen')
  const haken = page.getByRole('checkbox', { name: new RegExp(titel) })
  await haken.click()
  await expect(haken).toHaveCount(0)
  expect(await zugeklappt(page, titel)).not.toBe('')
  await page.getByRole('button', { name: /Rückgängig/ }).click()
  await expect(haken).not.toBeChecked()

  // Ein Filterwechsel blendet ohne Bewegung um
  await expect(page.locator('[data-bewegung]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('menuitem').first().click()
  await expect(page.locator('[data-bewegung]')).toHaveCount(0)
})

test('Heute und Wartung: Später und Erledigt klappen ein, der neue Termin wird genannt', async ({ page, request }) => {
  const anlegen = (name: string, letzteErledigung: string, jahre: number) =>
    apiJson(request, 'POST', '/api/faelligkeiten', {
      name,
      kategorie: 'fahrzeug',
      typ: 'intervall',
      letzte_erledigung_am: letzteErledigung,
      intervall_einheit: 'jahre',
      intervall_wert: jahre,
      warnung_tage_vorher: 30,
      quittierung_erforderlich: true,
    })
  // Zurückstellen geht nur vor dem Termin: fällig in 20 Tagen
  const bald = unique('Reifendruck')
  const vorEinemJahr = new Date()
  vorEinemJahr.setDate(vorEinemJahr.getDate() + 20)
  vorEinemJahr.setFullYear(vorEinemJahr.getFullYear() - 1)
  await anlegen(bald, vorEinemJahr.toISOString().slice(0, 10), 1)
  const name = unique('Gasprüfung')
  await anlegen(name, '2020-01-15', 2)

  await gotoHydrated(page, '/')
  const karte = page.getByRole('listitem').filter({ hasText: bald })
  await karte.getByRole('button', { name: 'Später' }).click()
  await karte.getByRole('button', { name: /^3 Tage/ }).click()
  await expect(karte).toHaveCount(0)
  expect(await zugeklappt(page, bald)).not.toBe('')

  await gotoHydrated(page, '/tools/wartung')
  const bereich = (titel: string) => page.getByRole('region', { name: titel })
  // Auf „Heute“ Zurückgestelltes steht hier mit dem Tag der Erinnerung und lässt sich weiter verschieben
  const zurueckgestellt = bereich('Steht bald an').locator('[data-termin]').filter({ hasText: bald })
  await expect(zurueckgestellt.getByText(/^Wir erinnern euch wieder am/)).toBeVisible()
  await zurueckgestellt.getByRole('button', { name: 'Später erinnern' }).click()
  await page.getByRole('radio', { name: 'In einer Woche' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Erinnern' }).click()
  await expect(page.getByText(new RegExp(`^Wir erinnern euch am .* wieder an „${bald}“`))).toBeVisible()

  const faellig = bereich('Steht bald an').locator('[data-termin]').filter({ hasText: name })
  await expect(faellig).toBeVisible()
  await faellig.getByRole('button', { name: 'Erledigt' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Erledigt' }).click()
  await expect(page.getByText(new RegExp(`„${name}“ ist erledigt, wieder fällig am \\d`))).toBeVisible()
  await expect(faellig).toHaveCount(0)
  await expect(bereich('Hat noch Zeit').getByText(name, { exact: true })).toBeVisible()
  expect(await zugeklappt(page, name)).not.toBe('')

  // Fehlgeschlagenes Löschen wird gemeldet
  await page.route('**/api/faelligkeiten/*', (r) =>
    r.request().method() === 'DELETE' ? r.fulfill({ status: 500, json: { success: false } }) : r.fallback()
  )
  await bereich('Hat noch Zeit').locator('[data-termin]').filter({ hasText: name }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(bereich('Verlauf').getByText('Beim Anlegen eingetragen')).toBeVisible()
  await page.getByRole('button', { name: 'Aktionen', exact: true }).first().click()
  await page.getByRole('menuitem', { name: 'Löschen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click()
  await expect(page.getByText('Löschen fehlgeschlagen', { exact: true }).first()).toBeVisible()
})

test('Vorschläge: Verworfenes klappt ein, danach erst der Leerzustand', async ({ page }) => {
  const vorschlag = (id: string, titel: string) => ({
    id, titel, kind: 'packing_add', status: 'open', begruendung: 'War oft dabei', payload: {}, kontext_typ: null,
    kontext_id: null, quelle: 'rule', fingerprint: id, snoozed_until: null, created_at: '2026-01-01', updated_at: '2026-01-01',
  })
  let offen = [vorschlag('v1', 'Sonnenschirm einpacken'), vorschlag('v2', 'Hängematte einpacken')]
  await page.route('**/api/suggestions', async (r) => {
    if (r.request().method() === 'POST') {
      const { id } = r.request().postDataJSON() as { id: string }
      offen = offen.filter((v) => v.id !== id)
    }
    await r.fulfill({ json: { success: true, data: offen } })
  })
  await gotoHydrated(page, '/tools/vorschlaege')
  for (const titel of ['Sonnenschirm einpacken', 'Hängematte einpacken']) {
    const karte = page.locator('#vorschlag-' + (titel.startsWith('Sonnen') ? 'v1' : 'v2'))
    await expect(karte).toBeVisible()
    if (process.env.E2E_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/vorschlaege.png` })
    await karte.getByRole('button', { name: 'Verwerfen' }).click()
    await expect(karte).toHaveCount(0)
    expect(await zugeklappt(page, titel)).not.toBe('')
  }
})
