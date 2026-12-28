import ExcelJS from 'exceljs'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Ausrüstungsimport (#324): Server-Batch inkl. neuer Stammdaten, Update und Rückgängig. */

type Item = {
  id: string
  was: string
  kategorie_id: string
  transport_id: string | null
  einzelgewicht: number
  is_standard?: boolean
  tags?: { titel: string }[]
}

async function equipment(request: APIRequestContext): Promise<Item[]> {
  const res = await request.get('/api/equipment-items')
  return ((await res.json()) as { data: Item[] }).data
}

test('Import-API: Stammdaten anlegen, aktualisieren, rückgängig machen', async ({ request }) => {
  const suffix = unique('').trim()
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: `HK ${suffix}` })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: `Küche ${suffix}`,
    hauptkategorieId: hk.id,
  })
  // Vorhandener Gegenstand, der per Import aktualisiert wird
  const first = await apiJson<{ data: { importId: string } }>(request, 'POST', '/api/equipment-items/import', {
    quelle: 'e2e',
    newHauptkategorien: [],
    newKategorien: [],
    newTransportmittel: [],
    newTags: [],
    create: [{ was: `Topf ${suffix}`, kategorie: { id: kat.id }, einzelgewicht: 1 }],
    update: [],
  })
  expect(first.data.importId).toBeTruthy()
  const topf = (await equipment(request)).find((e) => e.was === `Topf ${suffix}`)!
  expect(topf.einzelgewicht).toBe(1)

  const res = await apiJson<{ data: { importId: string; created: number; updated: number; newKategorien: number } }>(
    request,
    'POST',
    '/api/equipment-items/import',
    {
      quelle: 'e2e',
      newHauptkategorien: [{ titel: `Draußen ${suffix}` }],
      newKategorien: [{ titel: `Grillen ${suffix}`, hauptkategorie: { ref: 0 } }],
      newTransportmittel: [{ name: `Dachbox ${suffix}`, fahrzeugtyp: 'dachbox' }],
      newTags: [{ titel: `Strand ${suffix}` }],
      create: [
        {
          was: `Grill ${suffix}`,
          kategorie: { ref: 0 },
          transport: { ref: 0 },
          einzelgewicht: 4.5,
          is_standard: true,
          tags: [{ ref: 0 }],
          links: ['https://example.test/grill'],
          anschaffungsdatum: '2024-05-01',
        },
      ],
      update: [{ id: topf.id, was: `Topf ${suffix}`, kategorie: { id: kat.id }, einzelgewicht: 2.5 }],
    }
  )
  expect(res.data).toMatchObject({ created: 1, updated: 1, newKategorien: 1 })

  let items = await equipment(request)
  const grill = items.find((e) => e.was === `Grill ${suffix}`)!
  expect(grill).toMatchObject({ einzelgewicht: 4.5, is_standard: true })
  expect(grill.transport_id).toBeTruthy()
  expect(grill.tags?.map((t) => t.titel)).toEqual([`Strand ${suffix}`])
  expect(items.find((e) => e.id === topf.id)!.einzelgewicht).toBe(2.5)

  // Rückgängig: Grill weg, Topf zurück auf 1 kg, neue Kategorie weg
  const undo = await apiJson<{ data: { deleted: number; restored: number } }>(
    request,
    'POST',
    `/api/equipment-items/import/${res.data.importId}/undo`,
    {}
  )
  expect(undo.data).toMatchObject({ deleted: 1, restored: 1 })
  items = await equipment(request)
  expect(items.find((e) => e.was === `Grill ${suffix}`)).toBeUndefined()
  expect(items.find((e) => e.id === topf.id)!.einzelgewicht).toBe(1)
  const cats = ((await (await request.get('/api/categories')).json()) as { data: { titel: string }[] }).data
  expect(cats.some((c) => c.titel === `Grillen ${suffix}`)).toBe(false)

  // Zweites Rückgängig wird abgelehnt
  const again = await request.post(`/api/equipment-items/import/${res.data.importId}/undo`)
  expect(again.status()).toBe(409)
})

test('Import-Assistent: Einfügen aus Tabelle, Vorlage herunterladen und wieder einlesen', async ({ page }, testInfo) => {
  const suffix = unique('').trim()
  await gotoHydrated(page, '/ausruestung')
  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Aus Excel importieren' }).click()
  await expect(page.getByRole('heading', { name: 'Ausrüstung importieren' })).toBeVisible()

  // Weg A: Einfügen (Tab-getrennt wie aus Excel/Google Sheets)
  await page.getByRole('button', { name: /Einfügen/ }).click()
  await page
    .getByLabel(/Zellen inkl\. Überschriftenzeile/)
    .fill(
      `Gegenstand\tBereich\tKategorie\tWo\tGewicht\nLaterne ${suffix}\tDraußen ${suffix}\tLicht\tWW\t0,4\nStirnlampe ${suffix}\tDraußen ${suffix}\tLicht\tWW\t0,1`
    )
  await page.getByRole('button', { name: 'Übernehmen' }).click()
  await expect(page.getByRole('heading', { name: 'Zuordnung' })).toBeVisible()
  await expect(page.getByText(`Draußen ${suffix} › Licht`)).toBeVisible()

  // Weg A → B: In Vorlage übernehmen (vorbefüllte Excel-Datei)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'In Vorlage übernehmen' }).click()
  const download = await downloadPromise
  const xlsxPath = testInfo.outputPath('vorlage.xlsx')
  await download.saveAs(xlsxPath)

  await page.getByRole('button', { name: 'Weiter zur Vorschau' }).click()
  await expect(page.getByText('2 Neu')).toBeVisible()
  await expect(page.getByText(/Wird neu angelegt:.*1 Hauptkategorie, 1 Kategorie, 1 Transportmittel/)).toBeVisible()

  // Weg B: Vorlage wieder einlesen → ohne Zuordnung direkt in die Vorschau
  await page.getByRole('button', { name: 'Zurück' }).click()
  await page.getByRole('button', { name: 'Zurück' }).click()
  await page.locator('input[type="file"]').setInputFiles(xlsxPath)
  await expect(page.getByRole('heading', { name: 'Vorschau' })).toBeVisible()
  await expect(page.getByText('2 Neu')).toBeVisible()
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/import-vorschau.png` })
  }

  await page.getByRole('button', { name: '2 Gegenstände importieren' }).click()
  await expect(page.getByText('2 neu angelegt.')).toBeVisible()
  await page.getByRole('button', { name: 'Import rückgängig machen' }).click()
  await expect(page.getByText(/Import rückgängig gemacht: 2 entfernt/)).toBeVisible()
})

test('Vorlage ohne eigene Kategorien enthält die Vorschläge der Starter-Ausrüstung', async ({ page }, testInfo) => {
  for (const pfad of ['categories', 'main-categories']) {
    await page.route(`**/api/${pfad}`, (route) => route.fulfill({ json: { success: true, data: [] } }))
  }
  await gotoHydrated(page, '/ausruestung')
  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Aus Excel importieren' }).click()
  await expect(page.getByText(/Ihr habt noch keine Kategorien/)).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Vorlage herunterladen/ }).click()
  const pfad = testInfo.outputPath('leer.xlsx')
  await (await downloadPromise).saveAs(pfad)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(pfad)
  const listen = wb.getWorksheet('Listen')!
  expect(listen.getColumn(1).values).toContain('Küche')
  expect(listen.getColumn(2).values).toContain('Geschirr')
})

test('Vorschau: Kategorie unter falscher Hauptkategorie mit einem Klick berichtigen', async ({ page, request }) => {
  const suffix = unique('').trim()
  const richtig = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: `Innen ${suffix}` })
  await apiJson(request, 'POST', '/api/main-categories', { titel: `Außen ${suffix}` })
  await apiJson(request, 'POST', '/api/categories', { titel: `Kochen ${suffix}`, hauptkategorieId: richtig.id })
  await gotoHydrated(page, '/ausruestung')
  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Aus Excel importieren' }).click()
  await page.getByRole('button', { name: /Einfügen/ }).click()
  await page
    .getByLabel(/Zellen inkl\. Überschriftenzeile/)
    .fill(`Gegenstand\tHauptkategorie\tKategorie\nPfanne ${suffix}\tAußen ${suffix}\tKochen ${suffix}`)
  await page.getByRole('button', { name: 'Übernehmen' }).click()
  await page.getByRole('button', { name: 'Weiter zur Vorschau' }).click()
  const hinweis = page.getByText(`Gibt es schon unter „Innen ${suffix}“`)
  await expect(hinweis).toBeVisible()
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/import-falsche-hauptkategorie.png` })
  }
  await page.getByRole('button', { name: new RegExp(`Hauptkategorie „Innen ${suffix}“ verwenden`) }).click()
  await expect(hinweis).toHaveCount(0)
  await expect(page.getByText(`Innen ${suffix} › Kochen ${suffix}`, { exact: true })).toBeVisible()
  await expect(page.getByText(/Wird neu angelegt/)).toHaveCount(0)
})
