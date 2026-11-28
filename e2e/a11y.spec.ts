import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/**
 * #259: axe-Prüfung (WCAG 2.1 A/AA) der Hauptseiten. Schlägt bei Verstößen der Stufe
 * „serious“/„critical“ fehl; leichtere werden nur ausgegeben.
 */
const PAGES = ['/', '/urlaube', '/packliste', '/ausruestung', '/einstellungen/darstellung']

test.describe.configure({ timeout: 600_000 })

test('Hauptseiten ohne schwere Barrierefreiheits-Verstöße', async ({ page, request }) => {
  const vac = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('A11y'),
    startdatum: '2027-08-01',
    enddatum: '2027-08-05',
  })
  const pages = [...PAGES, `/urlaube/${vac.data.id}`]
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
