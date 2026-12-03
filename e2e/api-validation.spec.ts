import { expect, test, type APIRequestContext } from '@playwright/test'
import { apiJson, unique } from './helpers'

/**
 * Body-Validierung der API (#243/#301): echte Client-Payloads müssen weiter durchgehen
 * (Clients schicken optionale Felder teils als null), übergroße Eingaben werden abgelehnt.
 */

async function kategorie(request: APIRequestContext): Promise<string> {
  const hk = await apiJson<{ id: string }>(request, 'POST', '/api/main-categories', { titel: unique('HK') })
  const kat = await apiJson<{ id: string }>(request, 'POST', '/api/categories', {
    titel: unique('Kategorie'),
    hauptkategorieId: hk.id,
  })
  return kat.id
}

/** Wie `buildEquipmentApiPayload` (src/lib/equipment-form.ts) bei leerem Formular */
function equipmentPayload(kategorieId: string, was: string) {
  return {
    was,
    kategorie_id: kategorieId,
    transport_id: null,
    einzelgewicht: null,
    standard_anzahl: 1,
    status: 'Normal',
    details: null,
    is_standard: false,
    erst_abreisetag_gepackt: false,
    mitreisenden_typ: 'pauschal',
    in_pauschale_inbegriffen: false,
    standard_mitreisende: [],
    tags: [],
    links: [],
    mengenregel: null,
    anschaffungsdatum: null,
    ausgemustert_am: null,
  }
}

test('Ausrüstung anlegen und ändern mit null-Feldern wie im Formular', async ({ request }) => {
  const kat = await kategorie(request)
  const created = await apiJson<{ data: { id: string } }>(
    request,
    'POST',
    '/api/equipment-items',
    equipmentPayload(kat, unique('Campingstuhl'))
  )
  await apiJson(request, 'PUT', '/api/equipment-items', {
    id: created.data.id,
    ...equipmentPayload(kat, unique('Campingstuhl neu')),
    details: 'Klappbar',
  })
})

test('Rastplatz, Mitreisender und Fälligkeit mit typischen Client-Payloads', async ({ request }) => {
  await apiJson(request, 'POST', '/api/rastplaetze', {
    name: unique('Rastplatz'),
    bewertung: 'empfehlung',
    kategorie: 'rastplatz',
    merkmale: [],
    bemerkungen: null,
    adresse: null,
    ort: null,
    land: null,
    bundesland: null,
    lat: 51.1,
    lng: 10.4,
    google_place_id: null,
    entdeckt_urlaub_id: null,
  })
  // Frische Test-DB hat keine Standard-Gruppe → eine anlegen
  const gruppe = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/mitreisenden-gruppen', {
    name: unique('Familie'),
    urlaubStandardMitnehmen: true,
  })
  await apiJson(request, 'POST', '/api/mitreisende', {
    name: unique('Anna'),
    gruppeId: gruppe.data.id,
    farbe: null,
    koerpergewicht: null,
  })
  await apiJson(request, 'POST', '/api/faelligkeiten', {
    name: unique('Gasprüfung'),
    kategorie: 'sicherheit',
    typ: 'festes_datum',
    gueltig_bis: '2028-05-01',
    equipment_id: null,
    transport_id: null,
    notizen: null,
    warnung_tage_vorher: 30,
  })
})

test('Übergroße oder falsch typisierte Eingaben → 400 mit Feldhinweis', async ({ request }) => {
  const kat = await kategorie(request)
  const zuLang = await request.post('/api/equipment-items', {
    data: { ...equipmentPayload(kat, 'x'.repeat(301)) },
  })
  expect(zuLang.status()).toBe(400)
  expect(((await zuLang.json()) as { error: string }).error).toContain('was')

  const falscherTyp = await request.put('/api/packing-items/toggle-gruppe', {
    data: { packingItemId: 'a', gruppeId: 'b', gepackt: 'ja' },
  })
  expect(falscherTyp.status()).toBe(400)

  const keinJson = await request.post('/api/rastplaetze', {
    headers: { 'Content-Type': 'application/json' },
    data: '{kaputt',
  })
  expect(keinJson.status()).toBe(400)
})

test('Urlaubs-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const get = async (url: string, status = 200) => {
    const res = await request.get(url)
    const text = await res.text()
    expect(res.status(), `GET ${url} → ${res.status()}: ${text}`).toBe(status)
    return JSON.parse(text) as { success: boolean; data?: unknown; error?: string }
  }

  const urlaub = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('withAuth-Urlaub'),
    startdatum: '2027-07-10',
    enddatum: '2027-07-20',
  })
  const id = urlaub.data.id

  // vacations/[id]
  const detail = await get(`/api/vacations/${id}`)
  expect(detail.success).toBe(true)
  await get('/api/vacations/gibt-es-nicht', 404)

  // vacations/campingplaetze: Liste, je Urlaub, Speichern (leer)
  await get('/api/vacations/campingplaetze')
  await get(`/api/vacations/campingplaetze?urlaubId=${id}`)
  await apiJson(request, 'PUT', '/api/vacations/campingplaetze', { urlaubId: id, stays: [] })
  const ohneId = await request.put('/api/vacations/campingplaetze', { data: { stays: [] } })
  expect(ohneId.status()).toBe(400)

  // vacations/transports
  await get(`/api/vacations/transports?vacationId=${id}`)
  await get('/api/vacations/transports', 400)
  await apiJson(request, 'PUT', '/api/vacations/transports', { vacationId: id, ensureDefaults: true })

  // Stay-Routen mit unbekannter ID
  await get('/api/vacations/stays/gibt-es-nicht/emails')
  const stellplatz = await request.patch('/api/vacations/stays/gibt-es-nicht/stellplatz', {
    data: { stellplatz_lat: 51.1 },
  })
  expect(stellplatz.status()).toBe(404)
  const ungueltig = await request.patch('/api/vacations/stays/gibt-es-nicht/stellplatz', {
    data: { stellplatz_lat: 'nord' },
  })
  expect(ungueltig.status()).toBe(400)

  // routes
  const gleich = await apiJson<{ data: { provider: string } }>(request, 'POST', '/api/routes/segment', {
    fromId: 'a',
    toId: 'a',
  })
  expect(gleich.data.provider).toBe('haversine')
  const fehlt = await request.post('/api/routes/segment', { data: { fromId: 'a' } })
  expect(fehlt.status()).toBe(400)
  const ohnePlatz = await request.post('/api/routes/campingplatz', { data: {} })
  expect(ohnePlatz.status()).toBe(400)

  // booking-import
  await get('/api/booking-import?count=1')
  await get('/api/booking-import')
  const kaputt = await request.post('/api/booking-import', { data: '{kein json', headers: { 'content-type': 'application/json' } })
  expect(kaputt.status()).toBe(400)
  const leer = await request.post('/api/booking-import', { data: { action: 'unbekannt' } })
  expect(leer.status()).toBe(400)
})
