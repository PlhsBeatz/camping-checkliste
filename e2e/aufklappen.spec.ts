import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Bereiche klappen auf und zu statt zu springen; „Bewegung reduzieren“ gilt auch in den Grundbausteinen. */
test.use({ serviceWorkers: 'block' })

/** Sammelt die Namen aller CSS-Animationen, die auf der Seite starten */
const sammleAnimationen = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { animationen: string[] }
    w.animationen = []
    document.addEventListener('animationstart', (e) => w.animationen.push(e.animationName), true)
  })
const animationen = (page: Page) =>
  page.evaluate(() => (window as unknown as { animationen: string[] }).animationen.splice(0))

test('Jahresstreifen und Collapsible klappen auf und zu', async ({ page, request }) => {
  const titel = unique('Ostsee')
  await apiJson(request, 'POST', '/api/vacations', { titel, startdatum: '2013-06-01', enddatum: '2013-06-08' })
  await sammleAnimationen(page)

  await gotoHydrated(page, '/urlaube')
  // Als Link, denn die Statistik nennt den Titel womöglich auch
  const urlaub = page.getByRole('link', { name: new RegExp(titel) })
  const jahr = page.getByRole('button', { name: /^2013/ })
  await expect(jahr).toBeVisible()
  if ((await jahr.getAttribute('aria-expanded')) === 'true') await jahr.click()
  await expect(urlaub).toHaveCount(0)
  await animationen(page)
  await jahr.click()
  await expect(urlaub).toBeVisible()
  await expect.poll(() => animationen(page)).toContain('zeile-auf')
  await expect(page.locator('[data-aufklappen]')).toHaveCount(0)
  await jahr.click()
  await expect(urlaub).toHaveCount(0)
  expect(await animationen(page)).toContain('zeile-zu')

  await gotoHydrated(page, '/einstellungen/datensicherung')
  const auswahl = page.getByRole('button', { name: 'Bestimmte Urlaube' })
  await auswahl.click()
  await expect.poll(() => animationen(page)).toContain('collapsible-auf')
  await expect(page.getByText(titel)).toBeVisible()
})

test('Bewegung reduzieren: Aufklappen ohne Animation, Dialoge ohne Schieben und Zoomen', async ({ page, request }) => {
  const titel = unique('Nordsee')
  await apiJson(request, 'POST', '/api/vacations', { titel, startdatum: '2012-06-01', enddatum: '2012-06-08' })
  await sammleAnimationen(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })

  await gotoHydrated(page, '/urlaube')
  const urlaub = page.getByRole('link', { name: new RegExp(titel) })
  const jahr = page.getByRole('button', { name: /^2012/ })
  if ((await jahr.getAttribute('aria-expanded')) !== 'true') await jahr.click()
  await expect(urlaub).toBeVisible()
  await jahr.click()
  await expect(urlaub).toHaveCount(0)
  const gelaufen = await animationen(page)
  expect(gelaufen).not.toContain('zeile-auf')
  expect(gelaufen).not.toContain('zeile-zu')
  const uebergang = page.locator('.transition-transform').first()
  await expect(uebergang).toHaveCSS('transition-property', 'none')

  // Die letzte Definition von `enter` gewinnt: nur noch Deckkraft
  const enter = await page.evaluate(() => {
    // Fremde Stylesheets (Schriften) sind nicht lesbar
    const eigene = [...document.styleSheets].filter((s) => !s.href || s.href.startsWith(location.origin))
    const regeln = eigene.flatMap((s) => [...s.cssRules])
    const aktiv = regeln.flatMap((r) =>
      r instanceof CSSMediaRule ? (matchMedia(r.conditionText).matches ? [...r.cssRules] : []) : [r]
    )
    return aktiv.filter((r) => r instanceof CSSKeyframesRule && r.name === 'enter').at(-1)?.cssText ?? ''
  })
  expect(enter).toContain('opacity')
  expect(enter).not.toContain('transform')
})

test('Verlinkter Vorschlag leuchtet orange, nicht grün', async ({ page }) => {
  await page.route('**/api/suggestions', (r) =>
    r.fulfill({
      json: {
        success: true,
        data: [
          {
            id: 'v1', titel: 'Sonnenschirm einpacken', kind: 'packing_add', status: 'open', begruendung: null, payload: {},
            kontext_typ: null, kontext_id: null, quelle: 'rule', fingerprint: 'v1', snoozed_until: null,
            created_at: '2026-01-01', updated_at: '2026-01-01',
          },
        ],
      },
    })
  )
  await gotoHydrated(page, '/tools/vorschlaege')
  const farbe = await page.evaluate(() => {
    const el = document.createElement('div')
    el.className = 'suggestion-focus-flash'
    document.body.appendChild(el)
    return getComputedStyle(el).boxShadow
  })
  expect(farbe).toMatch(/rgba?\(23\d, 12\d, 3\d/)
})
