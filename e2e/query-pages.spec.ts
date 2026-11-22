import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/**
 * #246: Alle auf TanStack Query umgestellten Seiten einmal öffnen – ohne Laufzeitfehler,
 * Lade-Skeleton verschwindet. Erster Aufruf im Dev-Server kompiliert on demand (langsam).
 */
const PAGES = [
  '/',
  '/urlaube',
  '/ausruestung',
  '/campingplaetze',
  '/rastplaetze',
  '/pack-status',
  '/tools/wartung',
  '/tools/verbrauch',
  '/tools/checklisten',
  '/tools/optimierungen',
  '/tools/vorschlaege',
  '/einstellungen/kategorien',
  '/einstellungen/tags',
  '/einstellungen/mitreisende',
  '/einstellungen/transportmittel',
  '/einstellungen/verbrauch-medien',
  '/einstellungen/wartung-vorlagen',
  '/einstellungen/standort',
  '/einstellungen/feedback',
  '/einstellungen/infos',
]

test.describe.configure({ timeout: 600_000 })

test('umgestellte Seiten laden ohne Laufzeitfehler', async ({ page, request }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`${page.url()}: ${err.message}`))

  // Detailseiten mit echten Daten
  const vac = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('Querytest'),
    startdatum: '2027-09-01',
    enddatum: '2027-09-05',
  })
  const pages = [...PAGES, `/urlaube/${vac.data.id}`]

  for (const url of pages) {
    await gotoHydrated(page, url)
    await expect(page.getByRole('status', { name: /geladen/i })).toHaveCount(0, { timeout: 60_000 })
    await expect(page.getByText(/Application error|Unhandled Runtime Error/i)).toHaveCount(0)
  }
  expect(errors).toEqual([])
})
