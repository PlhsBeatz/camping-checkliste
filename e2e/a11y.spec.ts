import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/**
 * #259: axe-Prüfung (WCAG 2.1 A/AA) der Hauptseiten. Schlägt bei Verstößen der Stufe
 * „serious“/„critical“ fehl; leichtere werden nur ausgegeben.
 */
const PAGES = ['/', '/urlaube', '/packliste', '/pack-status', '/ausruestung', '/einstellungen/darstellung', '/hilfe', '/hilfe/packen']

const ymd = (offsetDays: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}

test.describe.configure({ timeout: 600_000 })

test('Hauptseiten ohne schwere Barrierefreiheits-Verstöße', async ({ page, request }) => {
  // Laufender Urlaub mit Packliste – sonst fehlen Heute-Kachel und Fortschrittsbalken
  // (in CI hingen sie davon ab, ob andere Tests vorher Daten angelegt hatten)
  const vac = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('A11y'),
    startdatum: ymd(-1),
    enddatum: ymd(3),
  })
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('A11y-HK') })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('A11y-Kategorie'),
    hauptkategorieId: hk.id,
  })
  await apiJson(request, 'POST', '/api/packing-items', {
    vacationId: vac.data.id,
    temporary: true,
    was: unique('Laterne'),
    kategorieId: kat.id,
  })
  const platz = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
    name: unique('A11y-Platz'),
    land: 'Deutschland',
    ort: 'Kassel',
    platz_typ: 'Stellplatz',
    pros: ['ruhig'],
    lat: 51.3,
    lng: 9.5,
  })
  const pages = [...PAGES, `/urlaube/${vac.data.id}`, `/campingplaetze/${platz.data.id}`]
  const schwer: string[] = []

  for (const url of pages) {
    await gotoHydrated(page, url)
    await expect(page.getByRole('status', { name: /geladen/i })).toHaveCount(0, { timeout: 60_000 })
    // Ohne Transitions – sonst misst axe Zwischenfarben beim Theme-Wechsel
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' })
    for (const scheme of ['light', 'dark'] as const) {
      // Theme ist klassenbasiert (next-themes, Default „light“)
      await page.evaluate((dark) => {
        document.documentElement.classList.toggle('dark', dark)
        document.documentElement.classList.toggle('light', !dark)
      }, scheme === 'dark')
      const result = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        // Next.js-Dev-Overlay gehört nicht zur App
        .exclude('nextjs-portal')
        .analyze()
      for (const v of result.violations) {
        const line = `${url} [${scheme}] ${v.impact}: ${v.id} – ${v.help} (${v.nodes.length}×: ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(' | ')})`
        console.log(line)
        if (v.impact === 'serious' || v.impact === 'critical') schwer.push(line)
      }
    }
  }
  expect(schwer, schwer.join('\n')).toEqual([])
})
