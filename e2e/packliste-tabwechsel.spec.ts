import { expect, test, type Page } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** #569: Beim Wechsel der Hauptkategorie gleiten beide Listen nebeneinander, nichts wird blass oder springt. */
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true })

type Bild = { deckkraft: number; listen: { text: string; x: number; y: number }[] }

/** Zeichnet je Einzelbild Lage und Deckkraft der sichtbaren Listen auf, während `aktion` läuft */
const aufzeichnen = async (page: Page, aktion: () => Promise<void>) => {
  await page.evaluate(() => {
    const w = window as unknown as { bilder: unknown[]; stopp: boolean }
    w.bilder = []
    w.stopp = false
    const bild = () => {
      const panels = [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]:not([hidden])')]
      let deckkraft = 1
      for (const p of panels)
        for (let e: HTMLElement | null = p; e; e = e.parentElement)
          deckkraft = Math.min(deckkraft, Number(getComputedStyle(e).opacity))
      w.bilder.push({
        deckkraft,
        listen: panels.map((p) => {
          const r = p.getBoundingClientRect()
          return { text: p.querySelector('h3')?.textContent ?? '', x: Math.round(r.x), y: Math.round(r.y) }
        }),
      })
      if (!w.stopp) requestAnimationFrame(bild)
    }
    bild()
  })
  await aktion()
  await expect(page.locator('[role="tabpanel"]:not([hidden])')).toHaveCount(1)
  return page.evaluate(() => {
    const w = window as unknown as { bilder: unknown[]; stopp: boolean }
    w.stopp = true
    return w.bilder
  }) as Promise<Bild[]>
}

/** Wischt über der Liste, wie ein Finger es täte */
const wische = (page: Page, richtung: 'links' | 'rechts') =>
  page.locator('[role="tabpanel"][data-state="active"]').evaluate((el, r) => {
    const punkt = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 500 })
    const [start, ende] = r === 'links' ? [300, 100] : [100, 300]
    const optionen = { bubbles: true, cancelable: true }
    const s = punkt(start)
    const e = punkt(ende)
    el.dispatchEvent(new TouchEvent('touchstart', { ...optionen, touches: [s], targetTouches: [s], changedTouches: [s] }))
    el.dispatchEvent(new TouchEvent('touchend', { ...optionen, touches: [], targetTouches: [], changedTouches: [e] }))
  }, richtung)

test('Packliste: Hauptkategorien wechseln wie beim Blättern', async ({ page, request }) => {
  const vacationId = (
    await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
      titel: unique('Blättern'), startdatum: '2033-08-01', enddatum: '2033-08-08',
    })
  ).data.id
  const kategorie = async (titel: string, anzahl: number, reihenfolge: number) => {
    const name = unique(titel)
    const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: name, reihenfolge })
    const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
      titel: `${titel} klein`, hauptkategorieId: hk.id,
    })
    for (let i = 1; i <= anzahl; i++) {
      await apiJson(request, 'POST', '/api/packing-items', {
        vacationId, temporary: true, was: `${titel} ${i}`, kategorieId: kat.id,
      })
    }
    return page.getByRole('tab', { name: new RegExp(name, 'i') })
  }
  const lang = await kategorie('Lang', 25, 1)
  const kurz = await kategorie('Kurz', 1, 2)
  const drei = await kategorie('Drei', 2, 3)

  await gotoHydrated(page, `/packliste?vacation=${vacationId}`)
  await expect(lang).toBeVisible({ timeout: 60_000 })
  await lang.click()
  await expect(page.getByText('Lang 1', { exact: true })).toBeVisible()
  await expect(page.locator('[role="tabpanel"]:not([hidden])')).toHaveCount(1)

  // Heruntergescrollt zur kürzeren Liste: Die alte gleitet nach links hinaus und bleibt dabei auf ihrer Höhe
  await page.getByText('Lang 25', { exact: true }).scrollIntoViewIfNeeded()
  const bilder = await aufzeichnen(page, () => wische(page, 'links'))
  await expect(kurz).toHaveAttribute('aria-selected', 'true')
  expect(Math.min(...bilder.map((b) => b.deckkraft))).toBe(1)
  const unterwegs = bilder.filter((b) => b.listen.length === 2)
  expect(unterwegs.length).toBeGreaterThan(2)
  const alte = bilder.flatMap((b) => b.listen.filter((l) => l.text === 'Lang klein'))
  const neue = unterwegs.flatMap((b) => b.listen.filter((l) => l.text === 'Kurz klein'))
  expect(new Set(alte.map((l) => l.y)).size).toBe(1)
  expect(alte.at(-1)!.x).toBeLessThan(alte[0]!.x)
  expect(neue[0]!.x).toBeGreaterThan(neue.at(-1)!.x)

  if (process.env.E2E_SCREENSHOT_DIR) {
    // Standbild mitten in der Bewegung, am Smartphone und mit Randspalte
    for (const [name, width] of [['smartphone', 390], ['pc', 1440]] as const) {
      await page.setViewportSize({ width, height: 844 })
      await page.waitForTimeout(500)
      await drei.click()
      await page.evaluate(() =>
        document.getAnimations().forEach((a) => {
          if (!(a instanceof CSSAnimation) || !a.animationName.startsWith('tab-')) return
          a.pause()
          a.currentTime = 50
        })
      )
      await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/tabwechsel-${name}.png` })
      await page.evaluate(() => document.getAnimations().forEach((a) => a.play()))
      await kurz.click()
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(500)
  }

  // Zweimal schnell weiter bzw. zurück: Auch der zweite Wechsel bewegt sich, am Ende steht alles still
  await wische(page, 'rechts')
  await expect(lang).toHaveAttribute('aria-selected', 'true')
  const schnell = await aufzeichnen(page, async () => {
    await wische(page, 'links')
    await wische(page, 'links')
  })
  await expect(drei).toHaveAttribute('aria-selected', 'true')
  expect(schnell.some((b) => b.listen.length === 2 && b.listen.some((l) => l.text === 'Drei klein'))).toBe(true)
  await expect(page.getByText('Drei 1', { exact: true })).toBeInViewport()

  // Reduzierte Bewegung: sofortiger Wechsel, nie zwei Listen
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const ruhig = await aufzeichnen(page, () => wische(page, 'rechts'))
  await expect(kurz).toHaveAttribute('aria-selected', 'true')
  expect(ruhig.every((b) => b.listen.length === 1)).toBe(true)
})
