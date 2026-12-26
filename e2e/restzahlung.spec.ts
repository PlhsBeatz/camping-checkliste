import { expect, test } from '@playwright/test'
import { apiJson, gotoHydrated, unique } from './helpers'

/** Offene Restzahlung (#536): Buchungsdetails und Formular */
test.use({ serviceWorkers: 'block' })

const inTagen = (tage: number) => new Date(Date.now() + tage * 86_400_000).toISOString().slice(0, 10)

test('Restzahlung: Betrag in den Buchungsdetails, folgt im Formular den Eingaben', async ({ page, request }) => {
  const platz = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/campingplaetze', {
    name: unique('Restzahlungsplatz'),
    land: 'Deutschland',
    ort: 'Waren',
    platz_typ: 'Urlaubsplatz',
  })
  const urlaub = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('Restzahlung'),
    startdatum: inTagen(60),
    enddatum: inTagen(67),
  })
  await apiJson(request, 'PUT', '/api/vacations/campingplaetze', {
    urlaubId: urlaub.data.id,
    stays: [{ campingplatzId: platz.data.id, startDatum: inTagen(60), endDatum: inTagen(67) }],
  })
  const detail = (await (await request.get(`/api/vacations/${urlaub.data.id}`)).json()) as { data: { stays: Array<{ id: string }> } }
  const stay = detail.data.stays[0]!
  const buchen = async (daten: object) => {
    const res = await request.patch(`/api/vacations/stays/${stay.id}/booking`, { data: { buchungsstatus: 'gebucht', waehrung: 'EUR', ...daten } })
    expect(res.status(), await res.text()).toBe(200)
  }
  const url = `/urlaube/${urlaub.data.id}?auswahl=station:${stay.id}&tab=buchung`
  const hinweis = page.getByRole('group', { name: 'Restzahlung' })
  const bild = async (name: string) => {
    if (process.env.E2E_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/${name}.png` })
  }

  await buchen({ preis_gesamt: 345, anzahlung_betrag: 100, restzahlung_faellig_am: inTagen(3) })
  await gotoHydrated(page, url)
  await expect(hinweis).toContainText(/245,00\s€/)
  await expect(hinweis).toContainText('in 3 Tagen fällig')
  await expect(page.getByText(/^345,00\s€$/)).toBeVisible()
  await expect(page.getByText(/^100,00\s€$/)).toBeVisible()
  await bild('restzahlung-bald')

  // Formular: Betrag folgt der Eingabe, bei „Bezahlt“ ist nichts mehr offen
  await page.getByRole('button', { name: 'Buchung bearbeiten' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Offene Restzahlung', { exact: false })).toContainText(/245,00\s€/)
  await dialog.getByRole('button', { name: /Weitere Felder/ }).click()
  // Das Feld setzt beim Fokussieren seinen Rohwert – erst danach markieren und tippen
  const anzahlung = dialog.locator('div:has(> label:text-is("Anzahlung")) input')
  await anzahlung.click()
  await expect(anzahlung).toHaveValue('100')
  await anzahlung.press('ControlOrMeta+a')
  await anzahlung.pressSequentially('150,50')
  await expect(dialog.getByText('Offene Restzahlung', { exact: false })).toContainText(/194,50\s€/)
  await bild('restzahlung-formular')
  await dialog.getByRole('combobox', { name: 'Status' }).click()
  await page.getByRole('option', { name: 'Bezahlt' }).click()
  await expect(dialog.getByText('Offene Restzahlung', { exact: false })).toHaveCount(0)

  await buchen({ preis_gesamt: 345, restzahlung_faellig_am: inTagen(-2) })
  await gotoHydrated(page, url)
  await expect(hinweis).toContainText(/345,00\s€/)
  await expect(hinweis).toContainText('seit 2 Tagen überfällig')
  await bild('restzahlung-ueberfaellig')

  await buchen({ preis_gesamt: 345, anzahlung_betrag: 345, restzahlung_faellig_am: inTagen(3) })
  await gotoHydrated(page, url)
  await expect(page.getByText(/^345,00\s€$/).first()).toBeVisible()
  await expect(hinweis).toHaveCount(0)
})
