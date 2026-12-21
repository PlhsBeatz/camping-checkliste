import { expect, test, type APIRequestContext } from '@playwright/test'
import { ADMIN, apiJson, gotoHydrated, unique } from './helpers'

/** Urlaub + Kategorie + temporärer Packlisten-Eintrag über die API (schnell, ohne UI). */
async function createPacklisteMitEintrag(request: APIRequestContext, was: string) {
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('HK') })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('Kategorie'),
    hauptkategorieId: hk.id,
  })
  const vac = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('Packtest'),
    startdatum: '2027-07-01',
    enddatum: '2027-07-08',
  })
  await apiJson(request, 'POST', '/api/packing-items', {
    vacationId: vac.data.id,
    temporary: true,
    was,
    kategorieId: kat.id,
  })
  return vac.data.id
}

async function isGepackt(request: APIRequestContext, vacationId: string, was: string): Promise<boolean> {
  const res = await request.get(`/api/packing-items?vacationId=${vacationId}`)
  const body = (await res.json()) as { data: { was: string; gepackt: boolean }[] }
  return body.data.find((i) => i.was === was)?.gepackt ?? false
}

test.describe('Login', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('meldet mit gültigen Zugangsdaten an und lehnt falsche ab', async ({ page }) => {
    await gotoHydrated(page, '/login')
    await page.locator('#email').fill(ADMIN.email)
    await page.locator('#password').fill('falsches-passwort-123')
    await page.getByRole('button', { name: /anmelden/i }).click()
    await expect(page).toHaveURL(/\/login/)
    await expect(page.getByText(/ungültig|falsch|fehlgeschlagen/i).first()).toBeVisible()

    await page.locator('#password').fill(ADMIN.password)
    await page.getByRole('button', { name: /anmelden/i }).click()
    await expect(page).not.toHaveURL(/\/login/, { timeout: 60_000 })
  })
  test('Datenschutzinfo ist ohne Anmeldung erreichbar und vom Login verlinkt (#411)', async ({ page }) => {
    await gotoHydrated(page, '/login')
    await page.getByRole('link', { name: 'Datenschutz' }).click()
    await expect(page).toHaveURL(/\/datenschutz$/)
    await expect(page.getByRole('heading', { name: 'Datenschutz', level: 1 })).toBeVisible()
    await expect(page.getByText(/OpenRouter/).first()).toBeVisible()
  })
})

test('Urlaub anlegen', async ({ page }) => {
  const titel = unique('Sommer am See')
  await gotoHydrated(page, '/urlaube')
  await page.getByRole('button', { name: 'Neuer Urlaub' }).click()
  await page.locator('#titel').fill(titel)

  await page.getByRole('button', { name: /Start- und Enddatum wählen/ }).click()
  // Zeitraum im zweiten angezeigten Monat (immer in der Zukunft – die Liste zeigt nur kommende Reisen)
  const naechsterMonat = page.getByRole('grid').nth(1)
  const tag = (n: number) =>
    naechsterMonat.locator('button[name="day"]:not(.day-outside)', { hasText: new RegExp(`^${n}$`) })
  await tag(10).click()
  await tag(15).click()
  await page.getByRole('button', { name: 'OK', exact: true }).click()

  await page.getByRole('button', { name: 'Urlaub erstellen' }).click()
  await expect(page.getByText(titel).first()).toBeVisible()
})

test('Packliste abhaken', async ({ page, request }) => {
  const was = unique('Zeltheringe')
  const vacationId = await createPacklisteMitEintrag(request, was)

  await gotoHydrated(page, `/packliste?vacation=${vacationId}`)
  // Erster Aufruf im Dev-Server kann dauern (Routen werden on demand kompiliert)
  await expect(page.getByText(was).first()).toBeVisible({ timeout: 60_000 })
  await page.getByRole('checkbox', { name: new RegExp(was) }).first().click()

  // Erster PUT nach Serverstart kann im Dev-Server >20 s dauern (on-demand-Kompilierung)
  await expect.poll(() => isGepackt(request, vacationId, was), { timeout: 60_000 }).toBe(true)
})

test('Offline abhaken → online synchronisiert', async ({ page, context, request }) => {
  const was = unique('Taschenlampe')
  const vacationId = await createPacklisteMitEintrag(request, was)

  await gotoHydrated(page, `/packliste?vacation=${vacationId}`)
  await expect(page.getByText(was).first()).toBeVisible({ timeout: 60_000 })

  await context.setOffline(true)
  await page.getByRole('checkbox', { name: new RegExp(was) }).first().click()
  // Server kennt die Änderung noch nicht
  expect(await isGepackt(request, vacationId, was)).toBe(false)

  await context.setOffline(false)
  await expect.poll(() => isGepackt(request, vacationId, was), { timeout: 60_000 }).toBe(true)
})

test('Wieder online, erste Sendung scheitert → Sync ohne Klick nachgeholt', async ({ page, context, request }) => {
  const was = unique('Stirnlampe')
  const vacationId = await createPacklisteMitEintrag(request, was)

  await gotoHydrated(page, `/packliste?vacation=${vacationId}`)
  await expect(page.getByText(was).first()).toBeVisible({ timeout: 60_000 })

  await context.setOffline(true)
  await page.getByRole('checkbox', { name: new RegExp(was) }).first().click()

  // Wie am Handy: „online“ gemeldet, aber die erste Sendung kommt nicht durch
  let abgefangen = 0
  await page.route('**/api/**', async (route) => {
    if (route.request().method() !== 'GET' && abgefangen === 0) {
      abgefangen++
      await route.abort('internetdisconnected')
      return
    }
    await route.fallback()
  })
  await context.setOffline(false)

  await expect.poll(() => abgefangen, { timeout: 30_000 }).toBe(1)
  // Ohne Klick auf „Erneut versuchen“: der nächste automatische Versuch (nach ~2 s) sendet
  await expect.poll(() => isGepackt(request, vacationId, was), { timeout: 30_000 }).toBe(true)
})

test('Listen über TanStack Query: Rastplätze und Wartungs-Vorlagen laden', async ({ page, request }) => {
  const name = unique('Rastplatz Query')
  await apiJson(request, 'POST', '/api/rastplaetze', {
    name,
    bewertung: 'empfehlung',
    kategorie: 'rastplatz',
    merkmale: [],
    lat: 51.1,
    lng: 10.4,
  })
  await gotoHydrated(page, '/rastplaetze')
  await expect(page.getByText(name).first()).toBeVisible()

  // Client-Navigation zurück: Daten kommen aus dem Query-Cache, Liste bleibt sichtbar
  await gotoHydrated(page, '/einstellungen/wartung-vorlagen')
  await expect(page.getByRole('status', { name: /werden geladen/ })).toHaveCount(0, { timeout: 30_000 })
  await page.goBack()
  await expect(page.getByText(name).first()).toBeVisible()
})

test('Packliste: Gegenstand über den Dialog „Gegenstände hinzufügen“ ergänzen', async ({ page, request }) => {
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('HK') })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('Kategorie'),
    hauptkategorieId: hk.id,
  })
  const was = unique('Campinglampe')
  await apiJson(request, 'POST', '/api/equipment-items', {
    was,
    kategorie_id: kat.id,
    standard_anzahl: 1,
    status: 'Normal',
    mitreisenden_typ: 'pauschal',
  })
  const vac = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('Dialogtest'),
    startdatum: '2027-08-01',
    enddatum: '2027-08-08',
  })

  await gotoHydrated(page, `/packliste?vacation=${vac.data.id}`)
  await page.getByRole('button', { name: 'Gegenstände hinzufügen' }).click({ timeout: 60_000 })
  await page.getByPlaceholder('Suche nach Gegenständen...').fill(was)
  await page.getByRole('dialog').getByText(was).click()
  await page.getByRole('button', { name: '1 Gegenstand hinzufügen' }).click()

  await expect
    .poll(
      async () => {
        const res = await request.get(`/api/packing-items?vacationId=${vac.data.id}`)
        const body = (await res.json()) as { data: { was: string }[] }
        return body.data.some((i) => i.was === was)
      },
      { timeout: 60_000 }
    )
    .toBe(true)
})

test('Transportmittel bearbeiten: Dialog und Katalog-Hinweis', async ({ page, request }) => {
  const name = unique('Wohnwagen')
  // Transportmittel gehören zu einem Haushalt – frische Test-DB hat noch keinen
  const gruppe = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/mitreisenden-gruppen', {
    name: unique('Haushalt'),
    urlaubStandardMitnehmen: true,
  })
  await apiJson(request, 'POST', '/api/transport-vehicles', {
    name,
    gruppeId: gruppe.data.id,
    fahrzeugtyp: 'wohnwagen',
    eigengewicht: 1200,
    zulGesamtgewicht: 1500,
  })
  await gotoHydrated(page, '/einstellungen/transportmittel')
  // innerster Container mit Name und Menü-Button = Fahrzeugzeile
  const row = page
    .locator('div')
    .filter({ hasText: name })
    .filter({ has: page.getByRole('button') })
    .last()
  await row.getByRole('button').last().click({ timeout: 60_000 })
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Transportmittel bearbeiten').first()).toBeVisible()

  // Katalog-Hook: ohne Hersteller/Modell kommt der Hinweis, kein Netzaufruf
  await dialog.getByRole('button', { name: 'Aus Katalog vorschlagen' }).click()
  await expect(dialog.getByText('Bitte Hersteller und Modell eingeben.')).toBeVisible()
})
