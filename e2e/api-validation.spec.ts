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

  // vacations/packstand: Fortschritt der Packliste
  expect((await get(`/api/vacations/packstand?vacationId=${id}`)).data).toMatchObject({ packed: 0, percent: 0 })
  await get('/api/vacations/packstand?vacationId=gibt-es-nicht', 404)
  await get('/api/vacations/packstand', 400)

  await apiJson(request, 'PUT', '/api/vacations/campingplaetze', { urlaubId: id, stays: [] })
  const ohneId = await request.put('/api/vacations/campingplaetze', { data: { stays: [] } })
  expect(ohneId.status()).toBe(400)

  // vacations/transports
  await get(`/api/vacations/transports?vacationId=${id}`)
  await get('/api/vacations/transports', 400)
  await apiJson(request, 'PUT', '/api/vacations/transports', { vacationId: id, ensureDefaults: true })

  // Stay-Routen mit unbekannter ID
  await get('/api/vacations/stays/gibt-es-nicht/emails', 404)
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

test('Packlisten-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string }) : {}
  }

  const urlaub = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('withAuth-Packliste'),
    startdatum: '2027-08-01',
    enddatum: '2027-08-10',
  })
  const vacationId = urlaub.data.id
  const kat = await kategorie(request)
  const gegenstand = await apiJson<{ data: { id: string } }>(
    request,
    'POST',
    '/api/equipment-items',
    equipmentPayload(kat, unique('Laterne'))
  )

  // Eintrag anlegen, laden, abhaken, ändern
  await status(
    await request.post('/api/packing-items', { data: { vacationId, gegenstandId: gegenstand.data.id } }),
    201,
    'POST packing-items'
  )
  const liste = await status(await request.get(`/api/packing-items?vacationId=${vacationId}`), 200, 'GET packing-items')
  const items = liste.data as { id: string; gegenstand_id: string | null }[]
  const eintrag = items.find((i) => i.gegenstand_id === gegenstand.data.id)
  expect(eintrag).toBeTruthy()
  const itemId = eintrag!.id

  await status(await request.put('/api/packing-items', { data: { id: itemId, gepackt: true } }), 200, 'PUT gepackt')
  const batch = await status(
    await request.patch('/api/packing-items/batch-update', {
      data: { vacationId, itemIds: [itemId], patch: { bemerkung: 'Akku laden' } },
    }),
    200,
    'PATCH batch-update'
  )
  expect(batch.success).toBe(true)

  // Lesende Routen
  await status(await request.get(`/api/pack-status?vacationId=${vacationId}`), 200, 'GET pack-status')
  await status(await request.get(`/api/packing-alternatives?vacationId=${vacationId}`), 200, 'GET alternatives')
  await status(await request.get('/api/packing-alternatives'), 200, 'GET alternatives ohne Urlaub')
  await status(
    await request.get(`/api/packing-alternatives/xor-ignore?vacationId=${vacationId}`),
    200,
    'GET xor-ignore'
  )

  // Pflichtfelder und Grenzen → 400
  await status(await request.get('/api/packing-items'), 400, 'GET packing-items ohne vacationId')
  await status(await request.get('/api/pack-status'), 400, 'GET pack-status ohne vacationId')
  await status(await request.delete('/api/packing-items'), 400, 'DELETE packing-items ohne id')
  await status(
    await request.post('/api/packing-alternatives/xor-ignore', { data: { vacationId } }),
    400,
    'POST xor-ignore ohne gruppeId'
  )
  await status(
    await request.put('/api/packing-items/toggle-mitreisender', { data: { packingItemId: itemId } }),
    400,
    'PUT toggle-mitreisender unvollständig'
  )
  await status(
    await request.delete('/api/packing-items/remove-mitreisender'),
    400,
    'DELETE remove-mitreisender ohne Parameter'
  )
  await status(
    await request.post('/api/packing-items/batch-delete', {
      data: { vacationId, itemIds: Array.from({ length: 41 }, (_, i) => `x${i}`) },
    }),
    400,
    'POST batch-delete über Limit'
  )
  await status(
    await request.patch('/api/pack-status/entry-weight', { data: { packEntryId: itemId, weight: 'schwer' } }),
    400,
    'PATCH entry-weight falscher Typ'
  )

  // Unbekannter Eintrag → 404
  await status(
    await request.patch('/api/pack-status/entry-weight', { data: { packEntryId: 'gibt-es-nicht', weight: 1 } }),
    404,
    'PATCH entry-weight unbekannt'
  )

  // Löschen und aus Snapshot wiederherstellen
  await status(await request.delete(`/api/packing-items?id=${itemId}`), 200, 'DELETE packing-items')
  const restored = await status(
    await request.post('/api/packing-items/restore', { data: { vacationId, item: eintrag } }),
    200,
    'POST restore'
  )
  expect(restored.data).toEqual({ id: itemId })
})

test('Ausrüstung und Stammdaten nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; id?: string; data?: unknown; error?: string }) : {}
  }

  // Ausrüstung: anlegen, einzeln/als Liste lesen, ersetzen, löschen
  const kat = await kategorie(request)
  const created = await apiJson<{ data: { id: string } }>(
    request,
    'POST',
    '/api/equipment-items',
    equipmentPayload(kat, unique('Gaskocher'))
  )
  const itemId = created.data.id
  const einzeln = await status(await request.get(`/api/equipment-items?id=${itemId}`), 200, 'GET equipment-items?id')
  expect((einzeln.data as { id: string }).id).toBe(itemId)
  const liste = await status(await request.get('/api/equipment-items'), 200, 'GET equipment-items')
  expect((liste.data as { id: string }[]).some((e) => e.id === itemId)).toBe(true)
  await status(await request.get('/api/equipment-items?id=gibt-es-nicht'), 404, 'GET equipment-items unbekannt')
  await status(await request.post('/api/equipment-items', { data: { was: 'ohne Kategorie' } }), 400, 'POST ohne kategorie_id')
  await status(await request.delete('/api/equipment-items'), 400, 'DELETE ohne id')

  await status(
    await request.post('/api/equipment-items/replace', {
      data: { source_id: 'gibt-es-nicht', was: 'Nachfolger', kategorie_id: kat },
    }),
    404,
    'POST replace unbekannte Quelle'
  )
  const ersetzt = await status(
    await request.post('/api/equipment-items/replace', {
      data: { source_id: itemId, was: unique('Gaskocher neu'), kategorie_id: kat },
    }),
    200,
    'POST replace'
  )
  const successorId = (ersetzt.data as { successor: { id: string } }).successor.id
  await status(await request.delete(`/api/equipment-items?id=${successorId}`), 200, 'DELETE equipment-items')

  // Ausrüstung nach Tags (mehrfacher Parameter)
  await status(await request.get('/api/equipment-by-tags?includeStandard=true'), 200, 'GET equipment-by-tags')
  await status(await request.get('/api/equipment-by-tags?tagIds=a&tagIds=b'), 200, 'GET equipment-by-tags mehrere')
  expect((await request.get('/api/equipment')).status(), 'alte Route /api/equipment entfernt').toBe(404)

  // Tag-Kategorien und Tags
  const tagKat = await status(
    await request.post('/api/tag-kategorien', { data: { titel: unique('Jahreszeit') } }),
    201,
    'POST tag-kategorien'
  )
  const tag = await status(
    await request.post('/api/tags', { data: { titel: unique('Winter'), tag_kategorie_id: tagKat.id } }),
    201,
    'POST tags'
  )
  await status(
    await request.put('/api/tags', {
      data: { id: tag.id, titel: unique('Winter neu'), tag_kategorie_id: tagKat.id, reihenfolge: 1 },
    }),
    200,
    'PUT tags'
  )
  await status(await request.get('/api/tags'), 200, 'GET tags')
  await status(await request.get('/api/tag-kategorien'), 200, 'GET tag-kategorien')
  await status(await request.post('/api/tags', { data: { titel: 'ohne Kategorie' } }), 400, 'POST tags unvollständig')
  await status(await request.delete(`/api/tags?id=${tag.id}`), 200, 'DELETE tags')
  await status(await request.delete(`/api/tag-kategorien?id=${tagKat.id}`), 200, 'DELETE tag-kategorien')
  await status(await request.delete('/api/tag-kategorien'), 400, 'DELETE tag-kategorien ohne id')

  // Haushalte und Mitreisende
  const gruppe = await status(
    await request.post('/api/mitreisenden-gruppen', { data: { name: unique('Haushalt') } }),
    200,
    'POST mitreisenden-gruppen'
  )
  const gruppeId = (gruppe.data as { id: string }).id
  const person = await status(
    await request.post('/api/mitreisende', { data: { name: unique('Oma'), gruppeId } }),
    200,
    'POST mitreisende'
  )
  const personId = (person.data as { id: string }).id
  await status(
    await request.post('/api/mitreisende', { data: { name: unique('Opa'), gruppeId: 'gibt-es-nicht' } }),
    400,
    'POST mitreisende unbekannter Haushalt'
  )
  await status(
    await request.put('/api/mitreisende', { data: { id: personId, name: unique('Oma neu'), gruppeId } }),
    200,
    'PUT mitreisende'
  )
  const mitGruppen = await status(await request.get('/api/mitreisende?includeGroups=1'), 200, 'GET mitreisende')
  expect(Array.isArray((mitGruppen as { gruppen?: unknown[] }).gruppen)).toBe(true)
  await status(await request.get(`/api/mitreisende/${personId}/berechtigungen`), 200, 'GET berechtigungen')
  await status(
    await request.put(`/api/mitreisende/${personId}/berechtigungen`, { data: { berechtigungen: [] } }),
    200,
    'PUT berechtigungen'
  )
  await status(
    await request.delete(`/api/mitreisenden-gruppen?id=${gruppeId}`),
    400,
    'DELETE Haushalt mit Mitgliedern'
  )
  await status(await request.delete(`/api/mitreisende?id=${personId}`), 200, 'DELETE mitreisende')
  await status(await request.delete(`/api/mitreisenden-gruppen?id=${gruppeId}`), 200, 'DELETE mitreisenden-gruppen')
})

test('Transportmittel-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string }) : {}
  }

  // Haushalt für das Fahrzeug
  const gruppe = await status(
    await request.post('/api/mitreisenden-gruppen', { data: { name: unique('Haushalt Fahrzeug') } }),
    200,
    'POST mitreisenden-gruppen'
  )
  const gruppeId = (gruppe.data as { id: string }).id

  // Transportmittel: anlegen, lesen, ändern, Nutzung prüfen
  await status(await request.post('/api/transport-vehicles', { data: { eigengewicht: 100 } }), 400, 'POST ohne Name')
  await status(
    await request.post('/api/transport-vehicles', {
      data: { name: 'Fremd', eigengewicht: 1000, zulGesamtgewicht: 1500, gruppeId: 'gibt-es-nicht' },
    }),
    400,
    'POST unbekannter Haushalt'
  )
  const name = unique('Wohnwagen')
  const created = await status(
    await request.post('/api/transport-vehicles', {
      data: { name, eigengewicht: 1100, zulGesamtgewicht: 1500, gruppeId },
    }),
    200,
    'POST transport-vehicles'
  )
  const tvId = (created.data as { id: string }).id
  const liste = await status(await request.get('/api/transport-vehicles'), 200, 'GET transport-vehicles')
  expect((liste.data as { id: string }[]).some((v) => v.id === tvId)).toBe(true)
  const usage = await status(await request.get(`/api/transport-vehicles?usageId=${tvId}`), 200, 'GET usageId')
  expect((usage.data as { inUse: boolean }).inUse).toBe(false)
  await status(
    await request.put('/api/transport-vehicles', {
      data: { id: tvId, name: `${name} 2`, eigengewicht: 1150, zulGesamtgewicht: 1500, gruppeId },
    }),
    200,
    'PUT transport-vehicles'
  )
  await status(await request.put('/api/transport-vehicles', { data: { name: 'ohne id' } }), 400, 'PUT ohne id')

  // Manuelles Festgewicht: anlegen, ändern, lesen, löschen
  await status(
    await request.post('/api/transport-vehicles/festgewicht-manuell', { data: { transportId: tvId, titel: 'Mover', gewicht: -1 } }),
    400,
    'POST festgewicht negativ'
  )
  await status(
    await request.post('/api/transport-vehicles/festgewicht-manuell', { data: { transportId: tvId, gewicht: 5 } }),
    400,
    'POST festgewicht ohne titel'
  )
  const fg = await status(
    await request.post('/api/transport-vehicles/festgewicht-manuell', {
      data: { transportId: tvId, titel: '  Mover  ', gewicht: 30 },
    }),
    200,
    'POST festgewicht-manuell'
  )
  const fgId = (fg.data as { id: string }).id
  await status(
    await request.put('/api/transport-vehicles/festgewicht-manuell', { data: { id: fgId, titel: 'Mover neu', gewicht: 32 } }),
    200,
    'PUT festgewicht-manuell'
  )
  await status(await request.get('/api/transport-vehicles/festgewicht'), 400, 'GET festgewicht ohne transportId')
  const festgewicht = await status(
    await request.get(`/api/transport-vehicles/festgewicht?transportId=${tvId}`),
    200,
    'GET festgewicht'
  )
  const manuell = (festgewicht.data as { manuell: { id: string; titel: string; gewicht: number }[] }).manuell
  expect(manuell.find((m) => m.id === fgId)).toMatchObject({ titel: 'Mover neu', gewicht: 32 })
  await status(await request.delete('/api/transport-vehicles/festgewicht-manuell'), 400, 'DELETE festgewicht ohne id')
  await status(await request.delete(`/api/transport-vehicles/festgewicht-manuell?id=${fgId}`), 200, 'DELETE festgewicht-manuell')

  // Katalog und Bilder: Validierung und Fälle ohne Bild/Treffer
  await status(await request.get('/api/transport-vehicles/katalog-lookup?hersteller=X'), 400, 'GET katalog-lookup ohne modell')
  const lookup = await status(
    await request.get(`/api/transport-vehicles/katalog-lookup?hersteller=${unique('Hersteller')}&modell=Gibt-es-nicht&baujahr=2020`),
    200,
    'GET katalog-lookup ohne Treffer'
  )
  expect(lookup.data).toBeNull()
  await status(await request.get(`/api/transport-vehicles/${tvId}/grundriss-image`), 404, 'GET grundriss-image ohne Bild')
  await status(await request.get('/api/transport-vehicles/katalog/gibt-es-nicht/image'), 404, 'GET katalog-image unbekannt')
  await status(await request.get('/api/transport-vehicles/katalog-image-proxy'), 400, 'GET image-proxy ohne url')
  await status(await request.get('/api/transport-vehicles/katalog-image-proxy?url=ftp://example.com/a.png'), 400, 'GET image-proxy ftp')
  await status(
    await request.post('/api/transport-vehicles/katalog-apply-image', { data: { mode: 'skip' } }),
    400,
    'POST apply-image ohne katalogId'
  )
  await status(
    await request.post('/api/transport-vehicles/katalog-apply-image', { data: { katalogId: 'k', mode: 'falsch' } }),
    400,
    'POST apply-image ungültiger mode'
  )

  // Aufräumen
  await status(await request.delete('/api/transport-vehicles'), 400, 'DELETE ohne id')
  await status(await request.delete(`/api/transport-vehicles?id=${tvId}`), 200, 'DELETE transport-vehicles')
  await status(await request.delete(`/api/mitreisenden-gruppen?id=${gruppeId}`), 200, 'DELETE mitreisenden-gruppen')
})

test('Checklisten-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; id?: string; data?: unknown; error?: string }) : {}
  }
  type Tree = {
    id: string
    titel: string
    hub_anlass?: string
    kategorien: { id: string; titel: string; eintraege: { id: string; text: string; erledigt: boolean | number }[] }[]
  }
  const liste = async () =>
    ((await status(await request.get('/api/checklisten'), 200, 'GET checklisten')).data as Tree[])

  // Checkliste anlegen (unbekannter Anlass → 'keine'), ändern, sortieren
  await status(await request.post('/api/checklisten', { data: { titel: '   ' } }), 400, 'POST ohne titel')
  await status(await request.post('/api/checklisten', { data: { titel: 123 } }), 400, 'POST titel falscher Typ')
  const titel = unique('Abfahrt-Check')
  const cl = await status(
    await request.post('/api/checklisten', { data: { titel, hub_anlass: 'gibt-es-nicht' } }),
    201,
    'POST checklisten'
  )
  const clId = cl.id as string
  expect((await liste()).find((c) => c.id === clId)?.hub_anlass).toBe('keine')
  await status(await request.put(`/api/checklisten/${clId}`, { data: {} }), 400, 'PUT ohne Felder')
  await status(await request.put(`/api/checklisten/${clId}`, { data: { titel: ' ' } }), 400, 'PUT leerer titel')
  await status(
    await request.put(`/api/checklisten/${clId}`, { data: { titel: `${titel} 2`, hub_anlass: 'abfahrt' } }),
    200,
    'PUT checklisten/[id]'
  )
  expect((await liste()).find((c) => c.id === clId)).toMatchObject({ titel: `${titel} 2`, hub_anlass: 'abfahrt' })
  await status(await request.put('/api/checklisten', { data: { orderedIds: [] } }), 400, 'PUT Reihenfolge leer')
  await status(await request.put('/api/checklisten', { data: { orderedIds: [clId] } }), 200, 'PUT Reihenfolge')

  // Kategorien
  await status(await request.post(`/api/checklisten/${clId}/kategorien`, { data: {} }), 400, 'POST Kategorie ohne titel')
  const k1 = (await status(
    await request.post(`/api/checklisten/${clId}/kategorien`, { data: { titel: 'Außen' } }),
    201,
    'POST Kategorie 1'
  )).id as string
  const k2 = (await status(
    await request.post(`/api/checklisten/${clId}/kategorien`, { data: { titel: 'Innen' } }),
    201,
    'POST Kategorie 2'
  )).id as string
  await status(
    await request.put(`/api/checklisten/${clId}/kategorien/${k2}`, { data: { titel: 'Innenraum' } }),
    200,
    'PUT Kategorie'
  )
  await status(
    await request.put(`/api/checklisten/${clId}/kategorien/reorder`, { data: { orderedIds: [k2, k1] } }),
    200,
    'PUT Kategorien-Reihenfolge'
  )

  // Einträge: anlegen, ändern, verschieben, abhaken, zurücksetzen, löschen
  await status(
    await request.post(`/api/checklisten/${clId}/eintraege`, { data: { kategorieId: k1 } }),
    400,
    'POST Eintrag ohne text'
  )
  const e1 = (await status(
    await request.post(`/api/checklisten/${clId}/eintraege`, { data: { kategorieId: k1, text: ' Stützen hoch ' } }),
    201,
    'POST Eintrag'
  )).id as string
  await status(
    await request.put(`/api/checklisten/${clId}/eintraege/${e1}`, { data: { text: 'Stützen hochkurbeln' } }),
    200,
    'PUT Eintrag'
  )
  await status(
    await request.put(`/api/checklisten/${clId}/eintraege/reorder`, {
      data: { updates: [{ id: e1, kategorie_id: k2, reihenfolge: 0 }] },
    }),
    200,
    'PUT Einträge-Reihenfolge'
  )
  await status(
    await request.put(`/api/checklisten/${clId}/eintraege/reorder`, { data: { updates: [{ id: e1 }] } }),
    400,
    'PUT Einträge-Reihenfolge ungültig'
  )
  await status(
    await request.patch(`/api/checklisten/${clId}/eintraege/${e1}`, { data: { erledigt: 'ja' } }),
    400,
    'PATCH erledigt falscher Typ'
  )
  await status(
    await request.patch(`/api/checklisten/${clId}/eintraege/gibt-es-nicht`, { data: { erledigt: true } }),
    404,
    'PATCH unbekannter Eintrag'
  )
  await status(
    await request.patch(`/api/checklisten/${clId}/eintraege/${e1}`, { data: { erledigt: true } }),
    200,
    'PATCH erledigt'
  )
  let eintrag = (await liste()).find((c) => c.id === clId)!.kategorien.flatMap((k) => k.eintraege).find((e) => e.id === e1)
  expect(eintrag).toMatchObject({ text: 'Stützen hochkurbeln' })
  expect(Boolean(eintrag?.erledigt)).toBe(true)
  const k2Eintraege = (await liste()).find((c) => c.id === clId)!.kategorien.find((k) => k.id === k2)!.eintraege
  expect(k2Eintraege.some((e) => e.id === e1)).toBe(true)

  await status(await request.post(`/api/checklisten/${clId}/reset`), 200, 'POST reset')
  eintrag = (await liste()).find((c) => c.id === clId)!.kategorien.flatMap((k) => k.eintraege).find((e) => e.id === e1)
  expect(Boolean(eintrag?.erledigt)).toBe(false)

  await status(await request.delete(`/api/checklisten/${clId}/eintraege/${e1}`), 200, 'DELETE Eintrag')
  await status(await request.delete(`/api/checklisten/${clId}/kategorien/${k1}`), 200, 'DELETE Kategorie')
  await status(await request.delete(`/api/checklisten/${clId}`), 200, 'DELETE Checkliste')
  expect((await liste()).some((c) => c.id === clId)).toBe(false)
})

test('Verbrauch-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string }) : {}
  }
  type Medium = { id: string; schluessel: string; name: string; ist_aktiv: boolean | number }
  type Messung = { id: string; typ: string; ereignisse?: { id: string; menge: number }[] }

  // Medien: Katalog aktivieren, eigenes anlegen/ändern, Ausrüstung verknüpfen, löschen
  await status(await request.post('/api/verbrauch-medien', { data: { schluessel: 'gibt-es-nicht' } }), 400, 'POST unbekannter Schlüssel')
  await status(await request.post('/api/verbrauch-medien', { data: {} }), 400, 'POST ohne Name')
  const gas = (await status(
    await request.post('/api/verbrauch-medien', { data: { schluessel: 'gas' } }),
    200,
    'POST Katalog gas'
  )).data as Medium
  const aktiv = (await status(await request.get('/api/verbrauch-medien?active=1'), 200, 'GET aktive Medien')).data as Medium[]
  expect(aktiv.some((m) => m.schluessel === 'gas')).toBe(true)

  const eigen = (await status(
    await request.post('/api/verbrauch-medien', { data: { name: unique('Holz'), messmodus: 'abnahme' } }),
    200,
    'POST eigenes Medium'
  )).data as Medium
  await status(await request.post('/api/verbrauch-medien', { data: { name: 'X', messmodus: 'quer' } }), 400, 'POST falscher Messmodus')
  const geaendert = (await status(
    await request.put(`/api/verbrauch-medien/${eigen.id}`, { data: { name: 'Brennholz', einheit: 'kg' } }),
    200,
    'PUT Medium'
  )).data as Medium
  expect(geaendert.name).toBe('Brennholz')
  await status(await request.get(`/api/verbrauch-medien/${eigen.id}`), 200, 'GET Medium')
  await status(await request.get('/api/verbrauch-medien/gibt-es-nicht'), 404, 'GET Medium unbekannt')

  const kat = await kategorie(request)
  const ausr = await apiJson<{ data: { id: string } }>(
    request,
    'POST',
    '/api/equipment-items',
    equipmentPayload(kat, unique('Feuerschale'))
  )
  await status(
    await request.put(`/api/verbrauch-medien/${eigen.id}/ausruestung`, { data: { equipment_ids: [ausr.data.id] } }),
    200,
    'PUT Medium-Ausrüstung'
  )
  const links = (await status(await request.get(`/api/verbrauch-medien/${eigen.id}/ausruestung`), 200, 'GET Medium-Ausrüstung'))
    .data as { equipment_id: string }[]
  expect(links.some((l) => l.equipment_id === ausr.data.id)).toBe(true)
  await status(await request.get('/api/verbrauch-medien/ausruestung'), 200, 'GET alle Links')
  await status(await request.get('/api/verbrauch-medien/gibt-es-nicht/ausruestung'), 404, 'GET Links unbekannt')

  // Messungen: anlegen, lesen, ändern, Ereignisse, löschen
  await status(await request.post('/api/verbrauch-messungen', { data: {} }), 400, 'POST Messung ohne typ')
  const messung = (await status(
    await request.post('/api/verbrauch-messungen', {
      data: { typ: gas.schluessel, messdatum_start: '2026-05-01', wert_start: 11, einheit: 'kg' },
    }),
    200,
    'POST Messung'
  )).data as Messung
  await status(
    await request.put(`/api/verbrauch-messungen/${messung.id}`, { data: { wert_ende: 3, messdatum_ende: '2026-05-08' } }),
    200,
    'PUT Messung'
  )
  const alle = (await status(await request.get('/api/verbrauch-messungen?all=1&ereignisse=0'), 200, 'GET Messungen'))
    .data as Messung[]
  expect(alle.some((m) => m.id === messung.id)).toBe(true)
  await status(await request.get(`/api/verbrauch-messungen?typ=${gas.schluessel}&since=2026-01-01`), 200, 'GET Messungen gefiltert')

  await status(
    await request.post(`/api/verbrauch-messungen/${messung.id}/ereignisse`, { data: { menge: 0 } }),
    400,
    'POST Ereignis menge 0'
  )
  const ereignis = (await status(
    await request.post(`/api/verbrauch-messungen/${messung.id}/ereignisse`, { data: { menge: 11, datum: '2026-05-04' } }),
    200,
    'POST Ereignis'
  )).data as { ereignis: { id: string } }
  const ereignisId = ereignis.ereignis.id
  await status(
    await request.put(`/api/verbrauch-messungen/${messung.id}/ereignisse/${ereignisId}`, { data: { menge: 5 } }),
    200,
    'PUT Ereignis'
  )
  await status(
    await request.put(`/api/verbrauch-messungen/andere-messung/ereignisse/${ereignisId}`, { data: { menge: 6 } }),
    404,
    'PUT Ereignis fremde Messung'
  )
  // Fremde Messung darf nichts verändert haben
  const ereignisse = (await status(await request.get(`/api/verbrauch-messungen/${messung.id}/ereignisse`), 200, 'GET Ereignisse'))
    .data as { id: string; menge: number }[]
  expect(ereignisse.find((e) => e.id === ereignisId)?.menge).toBe(5)
  await status(
    await request.delete(`/api/verbrauch-messungen/andere-messung/ereignisse/${ereignisId}`),
    404,
    'DELETE Ereignis fremde Messung'
  )
  await status(
    await request.delete(`/api/verbrauch-messungen/${messung.id}/ereignisse/${ereignisId}`),
    200,
    'DELETE Ereignis'
  )
  await status(await request.get(`/api/verbrauch-messungen/${messung.id}`), 200, 'GET Messung')
  await status(await request.delete(`/api/verbrauch-messungen/${messung.id}`), 200, 'DELETE Messung')
  await status(await request.get(`/api/verbrauch-messungen/${messung.id}`), 404, 'GET gelöschte Messung')

  // Endstand-Erinnerung: Validierung und unbekannter Urlaub
  await status(await request.post('/api/verbrauch/endstand-reminder', { data: {} }), 400, 'POST Erinnerung ohne urlaubId')
  await status(
    await request.post('/api/verbrauch/endstand-reminder', { data: { urlaubId: 'gibt-es-nicht' } }),
    404,
    'POST Erinnerung unbekannter Urlaub'
  )

  // Aufräumen
  await status(await request.delete(`/api/verbrauch-medien/${eigen.id}`), 200, 'DELETE Medium')
  await status(await request.delete(`/api/equipment-items?id=${ausr.data.id}`), 200, 'DELETE Ausrüstung')
})

test('Fälligkeiten-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string }) : {}
  }

  // Vorlagen: anlegen, lesen, ändern, löschen
  await status(await request.post('/api/faelligkeit-vorlagen', { data: { typ: 'intervall' } }), 400, 'POST Vorlage ohne name')
  await status(await request.post('/api/faelligkeit-vorlagen', { data: { name: 'X' } }), 400, 'POST Vorlage ohne typ')
  const vorlage = (await status(
    await request.post('/api/faelligkeit-vorlagen', {
      data: { name: unique('Reifen prüfen'), typ: 'intervall', intervall_einheit: 'monate', intervall_wert: 12 },
    }),
    201,
    'POST Vorlage'
  )).data as { id: string }
  const vorlagen = (await status(await request.get('/api/faelligkeit-vorlagen'), 200, 'GET Vorlagen')).data as { id: string }[]
  expect(vorlagen.some((v) => v.id === vorlage.id)).toBe(true)
  await status(await request.put(`/api/faelligkeit-vorlagen/${vorlage.id}`, { data: { name: '  ' } }), 400, 'PUT Vorlage leerer name')
  await status(
    await request.put(`/api/faelligkeit-vorlagen/${vorlage.id}`, { data: { hinweis: 'Profiltiefe messen' } }),
    200,
    'PUT Vorlage'
  )
  await status(await request.delete(`/api/faelligkeit-vorlagen/${vorlage.id}`), 200, 'DELETE Vorlage')

  // Fälligkeit an Ausrüstung: anlegen, filtern, ändern
  const kat = await kategorie(request)
  const ausr = await apiJson<{ data: { id: string } }>(
    request,
    'POST',
    '/api/equipment-items',
    equipmentPayload(kat, unique('Feuerlöscher'))
  )
  await status(await request.post('/api/faelligkeiten', { data: { name: 'ohne Typ' } }), 400, 'POST ohne typ')
  await status(
    await request.post('/api/faelligkeiten', { data: { name: 'X', typ: 'festes_datum', kategorie: 'unbekannt' } }),
    400,
    'POST falsche Kategorie'
  )
  const f = (await status(
    await request.post('/api/faelligkeiten', {
      data: {
        name: unique('Löscher prüfen'),
        kategorie: 'sicherheit',
        typ: 'festes_datum',
        gueltig_bis: '2020-01-01',
        equipment_id: ausr.data.id,
      },
    }),
    200,
    'POST Fälligkeit'
  )).data as { id: string }
  const gefiltert = (await status(
    await request.get(`/api/faelligkeiten?equipmentId=${ausr.data.id}`),
    200,
    'GET Fälligkeiten gefiltert'
  )).data as { id: string }[]
  expect(gefiltert.map((x) => x.id)).toEqual([f.id])
  await status(await request.get(`/api/faelligkeiten/${f.id}`), 200, 'GET Fälligkeit')
  await status(await request.get('/api/faelligkeiten/gibt-es-nicht'), 404, 'GET Fälligkeit unbekannt')
  await status(await request.put(`/api/faelligkeiten/${f.id}`, { data: { notizen: 'im Gaskasten' } }), 200, 'PUT Fälligkeit')

  // Übersichten
  await status(await request.get('/api/faelligkeiten/dashboard'), 200, 'GET Dashboard')
  const links = (await status(await request.get('/api/faelligkeiten/equipment-links'), 200, 'GET equipment-links'))
    .data as { ampel: Record<string, string>; faelligkeitId: Record<string, string> }
  expect(links.faelligkeitId[ausr.data.id]).toBe(f.id)
  const ampel = (await status(
    await request.get(`/api/faelligkeiten/equipment-ampel?ids=${ausr.data.id},gibt-es-nicht`),
    200,
    'GET equipment-ampel'
  )).data as { ampel: Record<string, string> }
  expect(ampel.ampel[ausr.data.id]).toBe('ueberfaellig')
  const leer = (await status(await request.get('/api/faelligkeiten/equipment-ampel'), 200, 'GET equipment-ampel leer'))
    .data as { ampel: Record<string, string> }
  expect(leer.ampel).toEqual({})
  await status(await request.get('/api/faelligkeiten/transport-summary?ids=gibt-es-nicht'), 200, 'GET transport-summary')

  // Historie: Eintrag anlegen, lesen (Paging), ändern, löschen
  await status(
    await request.post(`/api/faelligkeiten/${f.id}/historie`, { data: { ereignis_typ: 'kaputt' } }),
    400,
    'POST Historie falscher Typ'
  )
  await status(
    await request.post('/api/faelligkeiten/gibt-es-nicht/historie', { data: { ereignis_typ: 'notiz' } }),
    404,
    'POST Historie unbekannte Fälligkeit'
  )
  const eintrag = (await status(
    await request.post(`/api/faelligkeiten/${f.id}/historie`, {
      data: { ereignis_typ: 'notiz', datum: '2026-04-01', notiz: 'Druck ok' },
    }),
    200,
    'POST Historie'
  )).data as { id: string }
  await status(await request.get(`/api/faelligkeiten/${f.id}/historie?limit=abc&offset=-3`), 200, 'GET Historie ungültiges Paging')
  await status(
    await request.put(`/api/faelligkeiten/${f.id}/historie/${eintrag.id}`, { data: { notiz: 'Druck geprüft' } }),
    200,
    'PUT Historie'
  )
  await status(
    await request.put(`/api/faelligkeiten/${f.id}/historie/gibt-es-nicht`, { data: { notiz: 'x' } }),
    404,
    'PUT Historie unbekannt'
  )
  await status(await request.delete(`/api/faelligkeiten/${f.id}/historie/${eintrag.id}`), 200, 'DELETE Historie')

  // Aufräumen
  await status(await request.delete(`/api/faelligkeiten/${f.id}`), 200, 'DELETE Fälligkeit')
  await status(await request.get(`/api/faelligkeiten/${f.id}`), 404, 'GET gelöschte Fälligkeit')
  await status(await request.delete(`/api/equipment-items?id=${ausr.data.id}`), 200, 'DELETE Ausrüstung')
})

test('Optimierungen-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    try {
      return text ? (JSON.parse(text) as { success?: boolean; id?: string; data?: unknown; error?: string }) : {}
    } catch {
      return {}
    }
  }
  type Optimierung = { id: string; titel: string; notiz: string | null; status: string; prioritaet: string | null; links?: string[] }
  const lesen = async (id: string) =>
    (await status(await request.get(`/api/optimierungen/${id}`), 200, 'GET Optimierung')).data as Optimierung

  // Anlegen (auch mit Client-ID wie im Offline-Fall), Validierung
  await status(await request.post('/api/optimierungen', { data: { titel: '  ' } }), 400, 'POST ohne titel')
  await status(await request.post('/api/optimierungen', { data: { titel: 'X', status: 'fertig' } }), 400, 'POST ungültiger status')
  await status(await request.post('/api/optimierungen', { data: { titel: 'X', links: 'https://a.de' } }), 400, 'POST links kein Array')
  const clientId = `opt-${Date.now()}`
  const titel = unique('Markise nachrüsten')
  const created = await status(
    await request.post('/api/optimierungen', {
      data: { id: clientId, titel, notiz: 'Zeile 1\n', prioritaet: 'hoch', faelligkeit_modus: 'saisonstart', links: ['https://example.com/markise'] },
    }),
    201,
    'POST Optimierung'
  )
  expect(created.id).toBe(clientId)
  expect(await lesen(clientId)).toMatchObject({ titel, prioritaet: 'hoch', status: 'idee' })

  // Liste mit Statusfilter
  await status(await request.get('/api/optimierungen?status=kaputt'), 400, 'GET ungültiger Filter')
  const ideen = (await status(await request.get('/api/optimierungen?status=idee'), 200, 'GET Filter idee')).data as Optimierung[]
  expect(ideen.some((o) => o.id === clientId)).toBe(true)

  // Ändern: leerer Body, leerer Titel, Felder leeren
  await status(await request.put(`/api/optimierungen/${clientId}`, { data: {} }), 400, 'PUT ohne Felder')
  await status(await request.put(`/api/optimierungen/${clientId}`, { data: { titel: ' ' } }), 400, 'PUT leerer titel')
  await status(await request.put(`/api/optimierungen/${clientId}`, { data: { reihenfolge: 'eins' } }), 400, 'PUT reihenfolge kein number')
  await status(
    await request.put(`/api/optimierungen/${clientId}`, { data: { status: 'geplant', notiz: null, prioritaet: null } }),
    200,
    'PUT Optimierung'
  )
  expect(await lesen(clientId)).toMatchObject({ status: 'geplant', notiz: null, prioritaet: null })
  await status(await request.put('/api/optimierungen', { data: { orderedIds: [clientId] } }), 200, 'PUT Reihenfolge')
  await status(await request.put('/api/optimierungen', { data: {} }), 400, 'PUT Reihenfolge ohne IDs')

  // Fotos: Upload (multipart), Bild lesen, löschen
  await status(await request.get(`/api/optimierungen/${clientId}/fotos`), 200, 'GET Fotos')
  await status(
    await request.post(`/api/optimierungen/${clientId}/fotos`, { data: { file: 'kein multipart' } }),
    400,
    'POST Foto ohne multipart'
  )
  await status(
    await request.post(`/api/optimierungen/${clientId}/fotos`, {
      multipart: { file: { name: 'a.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') } },
    }),
    400,
    'POST Foto falscher Typ'
  )
  // 1×1-PNG
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64'
  )
  const foto = (await status(
    await request.post(`/api/optimierungen/${clientId}/fotos`, {
      multipart: { file: { name: 'a.png', mimeType: 'image/png', buffer: png } },
    }),
    201,
    'POST Foto'
  )).data as { id: string }
  const bild = await request.get(`/api/optimierungen/fotos/${foto.id}/image`)
  expect(bild.status()).toBe(200)
  expect(bild.headers()['content-type']).toMatch(/^image\//)
  await status(await request.get('/api/optimierungen/fotos/gibt-es-nicht/image'), 404, 'GET Bild unbekannt')
  await status(await request.delete(`/api/optimierungen/${clientId}/fotos/gibt-es-nicht`), 404, 'DELETE Foto unbekannt')
  await status(await request.delete(`/api/optimierungen/${clientId}/fotos/${foto.id}`), 200, 'DELETE Foto')

  // Löschen
  await status(await request.get('/api/optimierungen/gibt-es-nicht'), 404, 'GET unbekannt')
  await status(await request.delete(`/api/optimierungen/${clientId}`), 200, 'DELETE Optimierung')
  await status(await request.get(`/api/optimierungen/${clientId}`), 404, 'GET gelöschte Optimierung')
})

test('Rastplätze und Orts-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; archived?: boolean; data?: unknown; error?: string }) : {}
  }
  type Rastplatz = { id: string; name: string; bemerkungen: string | null; is_archived: boolean | number }

  // Rastplätze: anlegen, lesen, ändern, archivieren, löschen
  await status(
    await request.post('/api/rastplaetze', { data: { name: 'X', bewertung: 'empfehlung', kategorie: 'rastplatz' } }),
    400,
    'POST ohne Koordinaten'
  )
  await status(
    await request.post('/api/rastplaetze', {
      data: { name: 'X', bewertung: 'super', kategorie: 'rastplatz', lat: 50, lng: 9 },
    }),
    400,
    'POST ungültige Bewertung'
  )
  const name = unique('Autohof Kassel')
  const created = (await status(
    await request.post('/api/rastplaetze', {
      data: { name, bewertung: 'empfehlung', kategorie: 'autohof', merkmale: ['WC'], lat: 51.3, lng: 9.5, land: 'DE' },
    }),
    201,
    'POST Rastplatz'
  )).data as Rastplatz
  const einzeln = (await status(await request.get(`/api/rastplaetze/${created.id}`), 200, 'GET Rastplatz')).data as Rastplatz
  expect(einzeln.name).toBe(name)
  await status(await request.get('/api/rastplaetze/gibt-es-nicht'), 404, 'GET Rastplatz unbekannt')
  await status(await request.put('/api/rastplaetze', { data: { name: 'ohne id' } }), 400, 'PUT ohne id')
  const geaendert = (await status(
    await request.put('/api/rastplaetze', { data: { id: created.id, bemerkungen: 'Sauber, 24h' } }),
    200,
    'PUT Rastplatz'
  )).data as Rastplatz
  expect(geaendert).toMatchObject({ name, bemerkungen: 'Sauber, 24h' })

  await status(await request.delete('/api/rastplaetze'), 400, 'DELETE ohne id')
  await status(await request.delete('/api/rastplaetze?id=gibt-es-nicht'), 404, 'DELETE unbekannt')
  const archiviert = await status(
    await request.delete(`/api/rastplaetze?id=${created.id}&forceArchive=true`),
    200,
    'DELETE mit Archivieren'
  )
  expect(archiviert.archived).toBe(true)
  const aktiv = (await status(await request.get('/api/rastplaetze'), 200, 'GET Rastplätze')).data as Rastplatz[]
  expect(aktiv.some((r) => r.id === created.id)).toBe(false)
  const alle = (await status(await request.get('/api/rastplaetze?includeArchived=true'), 200, 'GET inkl. Archiv'))
    .data as Rastplatz[]
  expect(alle.some((r) => r.id === created.id)).toBe(true)
  const geloescht = await status(await request.delete(`/api/rastplaetze?id=${created.id}`), 200, 'DELETE Rastplatz')
  expect(geloescht.archived).toBe(false)

  // Google-/Places-Routen: nur Validierung (ohne API-Key-Aufrufe)
  await status(await request.post('/api/places/nearby', { data: { lat: 51 } }), 400, 'POST nearby ohne lng')
  await status(await request.post('/api/places/nearby', { data: { lat: 'x', lng: 9 } }), 400, 'POST nearby lat kein number')
  await status(await request.get('/api/places-photo?name=kein-places-name'), 400, 'GET places-photo ungültiger Name')
  await status(await request.get('/api/google-place-photos'), 400, 'GET google-place-photos ohne placeId')
  await status(await request.post('/api/google-place-from-link', { data: {} }), 400, 'POST from-link ohne url')
})

test('Profil- und Push-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string }) : {}
  }
  const raw = (method: 'put' | 'post', url: string, body: string) =>
    request[method](url, { data: body, headers: { 'Content-Type': 'application/json' } })

  // Heimatort: ändern und zurücksetzen
  type Heimat = { heimat_adresse: string | null; heimat_lat: number | null; heimat_lng: number | null }
  const heimatAlt = (await status(await request.get('/api/profile/home-location'), 200, 'GET Heimat')).data as Heimat
  await status(await request.put('/api/profile/home-location', { data: { lat: 200 } }), 400, 'PUT Heimat ungültige lat')
  await status(
    await request.put('/api/profile/home-location', { data: { heimatAdresse: ' Kassel ', lat: 51.31, lng: 9.48 } }),
    200,
    'PUT Heimat'
  )
  expect((await status(await request.get('/api/profile/home-location'), 200, 'GET Heimat neu')).data).toEqual({
    heimat_adresse: 'Kassel',
    heimat_lat: 51.31,
    heimat_lng: 9.48,
  })
  await status(
    await request.put('/api/profile/home-location', {
      data: { heimat_adresse: heimatAlt.heimat_adresse, lat: heimatAlt.heimat_lat, lng: heimatAlt.heimat_lng },
    }),
    200,
    'PUT Heimat zurücksetzen'
  )

  // Reise-GPS: ändern und zurücksetzen
  const gpsAlt = ((await status(await request.get('/api/profile/reise-gps'), 200, 'GET Reise-GPS')).data as { mode: string }).mode
  await status(await request.put('/api/profile/reise-gps', { data: { mode: 'immer' } }), 400, 'PUT Reise-GPS ungültig')
  const gps = (await status(await request.put('/api/profile/reise-gps', { data: { mode: 'off' } }), 200, 'PUT Reise-GPS'))
    .data as { mode: string }
  expect(gps.mode).toBe('off')
  await status(await request.put('/api/profile/reise-gps', { data: { mode: gpsAlt } }), 200, 'PUT Reise-GPS zurücksetzen')

  // Push-Einstellungen: kaputtes JSON jetzt 400, Pflichtschalter, zurücksetzen
  type PushSettings = Record<string, unknown> & { enabled: boolean; rastplatzNearby: boolean; optimierungFaelligkeit: boolean }
  const pushAlt = (await status(await request.get('/api/profile/push-settings'), 200, 'GET Push-Einstellungen')).data as PushSettings
  await status(await raw('put', '/api/profile/push-settings', '{kaputt'), 400, 'PUT Push kaputtes JSON')
  await status(await request.put('/api/profile/push-settings', { data: { enabled: true } }), 400, 'PUT Push ohne Pflichtschalter')
  const neu = (await status(
    await request.put('/api/profile/push-settings', {
      data: { ...pushAlt, verbrauchEndstand: false, feedbackNotifyMode: 'gibt-es-nicht' },
    }),
    200,
    'PUT Push-Einstellungen'
  )).data as PushSettings
  expect(neu).toMatchObject({ verbrauchEndstand: false, feedbackNotifyMode: 'done' })
  await status(await request.put('/api/profile/push-settings', { data: pushAlt }), 200, 'PUT Push zurücksetzen')

  // Push-Abo: Status, ungültiges Abo, anlegen und entfernen
  await status(await request.get('/api/push/subscribe'), 200, 'GET VAPID-Status')
  await status(await request.post('/api/push/subscribe', { data: { endpoint: 'https://push.example/x' } }), 400, 'POST Abo ohne keys')
  const endpoint = `https://push.example.test/${unique('abo')}`
  await status(
    await request.post('/api/push/subscribe', { data: { endpoint, keys: { p256dh: 'p256dh-test', auth: 'auth-test' } } }),
    200,
    'POST Abo'
  )
  await status(await request.delete('/api/push/subscribe', { data: {} }), 400, 'DELETE Abo ohne endpoint')
  await status(await request.delete('/api/push/subscribe', { data: { endpoint } }), 200, 'DELETE Abo')

  // Push auslösen: kaputtes JSON und ungültiges Payload → 400
  await status(await raw('post', '/api/push/notify', '{kaputt'), 400, 'POST notify kaputtes JSON')
  await status(await request.post('/api/push/notify', { data: { type: 'x' } }), 400, 'POST notify ungültiges Payload')
})

test('Campingplatz-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string; archived?: boolean }) : {}
  }
  type Cp = { id: string; name: string; ort: string; lat: number | null; is_archived?: boolean; urlaube_zuordnungen: number }
  type Foto = { id: string; is_cover?: boolean }

  // Anlegen: Pflichtfelder, Typprüfung, Erfolg (ohne Webseite → keine Platzplan-Recherche)
  await status(await request.post('/api/campingplaetze', { data: { name: 'Nur Name' } }), 400, 'POST ohne Pflichtfelder')
  await status(
    await request.post('/api/campingplaetze', { data: { name: 'x', land: 'DE', ort: 'y', platz_typ: 'Stellplatz', lat: 200 } }),
    400,
    'POST ungültige lat'
  )
  const name = unique('Platz')
  const cp = (await status(
    await request.post('/api/campingplaetze', {
      data: { name, land: 'Deutschland', ort: 'Kassel', platz_typ: 'Stellplatz', pros: ['ruhig'], cons: null, webseite: null },
    }),
    201,
    'POST Campingplatz'
  )).data as Cp
  expect(cp).toMatchObject({ name, ort: 'Kassel', urlaube_zuordnungen: 0 })

  // Liste, Detail, Ändern
  const liste = (await status(await request.get('/api/campingplaetze'), 200, 'GET Liste')).data as Cp[]
  expect(liste.some((c) => c.id === cp.id)).toBe(true)
  const detail = (await status(await request.get(`/api/campingplaetze/${cp.id}`), 200, 'GET Detail')).data as {
    campingplatz: Cp
    fotos: Foto[]
  }
  expect(detail.campingplatz.id).toBe(cp.id)
  await status(await request.get('/api/campingplaetze/gibt-es-nicht'), 404, 'GET Detail unbekannt')
  await status(await request.put('/api/campingplaetze', { data: { ort: 'Fulda' } }), 400, 'PUT ohne id')
  const geaendert = (await status(
    await request.put('/api/campingplaetze', { data: { id: cp.id, ort: 'Fulda', lat: 50.55, lng: 9.68 } }),
    200,
    'PUT Campingplatz'
  )).data as Cp
  expect(geaendert).toMatchObject({ ort: 'Fulda', lat: 50.55 })

  // Archivieren per PUT, Liste mit includeArchived
  await status(await request.put('/api/campingplaetze', { data: { id: cp.id, is_archived: true } }), 200, 'PUT archivieren')
  const ohneArchiv = (await status(await request.get('/api/campingplaetze'), 200, 'GET ohne Archiv')).data as Cp[]
  expect(ohneArchiv.some((c) => c.id === cp.id)).toBe(false)
  const mitArchiv = (await status(await request.get('/api/campingplaetze?includeArchived=true'), 200, 'GET mit Archiv'))
    .data as Cp[]
  expect(mitArchiv.some((c) => c.id === cp.id)).toBe(true)
  await status(await request.put('/api/campingplaetze', { data: { id: cp.id, is_archived: false } }), 200, 'PUT reaktivieren')

  // Fotos: Validierung, Upload, Reihenfolge, Cover, Bild, Löschen
  await status(
    await request.post(`/api/campingplaetze/${cp.id}/fotos`, { data: { google_photo_name: 'kein-places' } }),
    400,
    'POST Foto ungültiger Google-Name'
  )
  await status(await request.post('/api/campingplaetze/gibt-es-nicht/fotos', { data: {} }), 404, 'POST Foto unbekannter Platz')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  )
  const hochladen = async (label: string) =>
    (await status(
      await request.post(`/api/campingplaetze/${cp.id}/fotos`, {
        multipart: { file: { name: 'pixel.png', mimeType: 'image/png', buffer: png } },
      }),
      201,
      label
    )).data as Foto
  const foto1 = await hochladen('POST Foto 1')
  const foto2 = await hochladen('POST Foto 2')
  const fotos = (await status(await request.get(`/api/campingplaetze/${cp.id}/fotos`), 200, 'GET Fotos')).data as Foto[]
  expect(fotos.map((f) => f.id).sort()).toEqual([foto1.id, foto2.id].sort())

  await status(await request.post(`/api/campingplaetze/${cp.id}/fotos/reorder`, { data: { orderedIds: [] } }), 400, 'Reorder leer')
  await status(
    await request.post(`/api/campingplaetze/${cp.id}/fotos/reorder`, { data: { orderedIds: 'x' } }),
    400,
    'Reorder kein Array'
  )
  await status(
    await request.post(`/api/campingplaetze/${cp.id}/fotos/reorder`, { data: { orderedIds: [foto2.id, foto1.id] } }),
    200,
    'Reorder'
  )
  await status(await request.patch(`/api/campingplaetze/${cp.id}/fotos/${foto2.id}`, { data: {} }), 400, 'PATCH ohne setCover')
  await status(await request.patch(`/api/campingplaetze/${cp.id}/fotos/${foto2.id}`, { data: { setCover: true } }), 200, 'PATCH Cover')
  await status(
    await request.patch(`/api/campingplaetze/${cp.id}/fotos/gibt-es-nicht`, { data: { setCover: true } }),
    400,
    'PATCH Cover unbekanntes Foto'
  )

  const bild = await request.get(`/api/campingplaetze/fotos/${foto1.id}/image?maxWidthPx=abc`)
  expect(bild.status(), 'GET Bild').toBe(200)
  expect(bild.headers()['content-type']).toMatch(/^image\//)
  await status(await request.get('/api/campingplaetze/fotos/gibt-es-nicht/image'), 404, 'GET Bild unbekannt')

  await status(await request.delete(`/api/campingplaetze/${cp.id}/fotos/${foto1.id}`), 200, 'DELETE Foto')
  await status(await request.delete(`/api/campingplaetze/${cp.id}/fotos/${foto1.id}`), 404, 'DELETE Foto erneut')

  // KI-/Recherche-Routen: nur Validierung bzw. 404 (keine externen Aufrufe)
  await status(await request.post('/api/campingplaetze/research-preview', { data: {} }), 400, 'Research-Preview ohne Name')
  await status(
    await request.post('/api/campingplaetze/research-preview', { data: { name: 'x'.repeat(301) } }),
    400,
    'Research-Preview Name zu lang'
  )
  await status(await request.post('/api/campingplaetze/gibt-es-nicht/research-platzplan'), 404, 'Platzplan unbekannt')
  await status(await request.post('/api/campingplaetze/gibt-es-nicht/check-updates'), 404, 'Check-Updates unbekannt')

  // Löschen: ohne id 400, sonst direkt gelöscht (keine Urlaubs-Zuordnung)
  await status(await request.delete('/api/campingplaetze'), 400, 'DELETE ohne id')
  const geloescht = await status(await request.delete(`/api/campingplaetze?id=${cp.id}`), 200, 'DELETE Campingplatz')
  expect(geloescht.archived).toBe(false)
  await status(await request.get(`/api/campingplaetze/${cp.id}`), 404, 'GET nach Löschen')
})

test('Feedback-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string }) : {}
  }

  // Lesend: Roadmap, eigene Meldungen, unbekannte Meldung
  const roadmap = (await status(await request.get('/api/feedback/roadmap'), 200, 'GET Roadmap')).data as {
    upcoming: unknown[]
    unscheduled: unknown[]
  }
  expect(Array.isArray(roadmap.upcoming)).toBe(true)
  const mine = (await status(await request.get('/api/feedback/mine'), 200, 'GET eigene Meldungen')).data
  expect(Array.isArray(mine)).toBe(true)
  await status(await request.get('/api/feedback/mine/gibt-es-nicht'), 404, 'GET unbekannte Meldung')

  // Melden: nur Validierung – ein gültiger Aufruf legte mit Token ein echtes GitHub-Issue an
  await status(
    await request.post('/api/feedback', { data: '{kaputt', headers: { 'Content-Type': 'application/json' } }),
    400,
    'POST kaputtes JSON'
  )
  await status(
    await request.post('/api/feedback', { data: { title: 'x'.repeat(201), description: 'd', type: 'bug' } }),
    400,
    'POST Titel zu lang'
  )
  await status(await request.post('/api/feedback', { data: { title: 42, type: 'bug' } }), 400, 'POST Titel keine Zeichenkette')
})

test('Vorschläge-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string }) : {}
  }

  // Liste, Zähler, Einzelabruf
  const count = (await status(await request.get('/api/suggestions?count=1'), 200, 'GET Zähler')).data as { count: number }
  expect(typeof count.count).toBe('number')
  expect(Array.isArray((await status(await request.get('/api/suggestions'), 200, 'GET offen')).data)).toBe(true)
  expect(Array.isArray((await status(await request.get('/api/suggestions?status=all&kind=gibt-es-nicht'), 200, 'GET alle')).data)).toBe(true)
  expect((await status(await request.get('/api/suggestions?id=gibt-es-nicht'), 200, 'GET unbekannte id')).data).toEqual([])

  // Aktionen: Pflichtfelder, Typprüfung, unbekannter Vorschlag
  await status(await request.post('/api/suggestions', { data: { action: 'dismiss' } }), 400, 'POST ohne id')
  await status(await request.post('/api/suggestions', { data: { id: 'x', action: 'snooze', days: 'sieben' } }), 400, 'POST days kein number')
  await status(await request.post('/api/suggestions', { data: { id: 'gibt-es-nicht', action: 'dismiss' } }), 404, 'POST unbekannter Vorschlag')

  // Kategorie-Vorschlag: zu kurzer Name → null (ohne KI-Aufruf), falscher Typ → 400
  expect((await status(await request.post('/api/suggestions/category', { data: { name: 'a' } }), 200, 'POST Kategorie kurz')).data).toBeNull()
  await status(await request.post('/api/suggestions/category', { data: { name: 42 } }), 400, 'POST Kategorie kein Text')

  // Pack-Hinweise
  await status(await request.get('/api/suggestions/packing-hints'), 400, 'GET Pack-Hinweise ohne vacationId')
  await status(await request.get('/api/suggestions/packing-hints?vacationId=gibt-es-nicht'), 404, 'GET Pack-Hinweise unbekannter Urlaub')
  const hinweisUrlaub = await apiJson<{ data: { id: string } }>(request, 'POST', '/api/vacations', {
    titel: unique('Hinweis-Urlaub'),
    startdatum: '2027-08-01',
    enddatum: '2027-08-10',
  })
  const hints = (await status(
    await request.get(`/api/suggestions/packing-hints?vacationId=${hinweisUrlaub.data.id}`),
    200,
    'GET Pack-Hinweise'
  )).data as { packingHints: unknown[]; frequentAdds: unknown[] }
  await request.delete(`/api/vacations?id=${hinweisUrlaub.data.id}`)
  expect(Array.isArray(hints.packingHints)).toBe(true)

  // Vorbelegung „temporär → Ausrüstung“
  await status(await request.get('/api/suggestions/temp-promote-prefill?was=Zelt'), 400, 'GET Prefill ohne Kategorie')
  const kategorieId = await kategorie(request)
  const prefill = (await status(
    await request.get(`/api/suggestions/temp-promote-prefill?was=${encodeURIComponent(' Zelt ')}&kategorie_id=${kategorieId}`),
    200,
    'GET Prefill'
  )).data as { form: { was: string }; sampleCount: number }
  // Ohne frühere temporäre Einträge keine Vorbelegung außer dem (getrimmten) Namen
  expect(prefill.form.was).toBe('Zelt')
  expect(prefill.sampleCount).toBe(0)
})

test('Hinweise-Routen (attention) nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string; badgeCount?: number }) : {}
  }
  const raw = (body: string) =>
    request.post('/api/attention/snooze', { data: body, headers: { 'Content-Type': 'application/json' } })

  // Feed: Zähler, voll, mit Position
  const zaehler = await status(await request.get('/api/attention?count=1'), 200, 'GET Zähler')
  expect(typeof zaehler.badgeCount).toBe('number')
  const feed = (await status(await request.get('/api/attention?lat=51.3&lng=9.5'), 200, 'GET Feed')).data as { items: unknown[] }
  expect(Array.isArray(feed.items)).toBe(true)

  // Zurückstellen: Validierung und unbekannter Eintrag
  await status(await raw('{kaputt'), 400, 'POST kaputtes JSON')
  await status(await raw('[1]'), 400, 'POST kein Objekt')
  await status(await request.post('/api/attention/snooze', { data: { days: 3 } }), 400, 'POST ohne item_key')
  await status(await request.post('/api/attention/snooze', { data: { item_key: 'x', days: 3, until: '2030-01-01' } }), 400, 'POST days und until')
  await status(await request.post('/api/attention/snooze', { data: { item_key: 'x', days: 5 } }), 400, 'POST days ungültig')
  await status(await request.post('/api/attention/snooze', { data: { item_key: 'x', until: 'morgen' } }), 400, 'POST until ungültig')
  await status(await request.post('/api/attention/snooze', { data: { item_key: 'gibt-es-nicht', days: '3' } }), 404, 'POST unbekannter Eintrag')
})

test('Auth-Routen (assign-me, logout-all) nach Umstellung auf withAuth (#346)', async ({ request, playwright, baseURL }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; error?: string }) : {}
  }

  // Zuordnung: Pflichtfeld, Typprüfung, unbekannter Mitreisender
  await status(await request.post('/api/auth/assign-me', { data: {} }), 400, 'assign-me ohne mitreisenderId')
  await status(await request.post('/api/auth/assign-me', { data: { mitreisenderId: 42 } }), 400, 'assign-me keine Zeichenkette')
  await status(await request.post('/api/auth/assign-me', { data: { mitreisenderId: 'gibt-es-nicht' } }), 404, 'assign-me unbekannt')

  // Ohne Sitzung: 401 (mit Sitzung würde logout-all die geteilte Admin-Sitzung der übrigen Tests beenden)
  const anonym = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  try {
    await status(await anonym.post('/api/auth/logout-all'), 401, 'logout-all ohne Sitzung')
    await status(await anonym.post('/api/auth/assign-me', { data: { mitreisenderId: 'x' } }), 401, 'assign-me ohne Sitzung')
  } finally {
    await anonym.dispose()
  }
})

test('Integrations-Verwaltung nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string }) : {}
  }

  // Kalender-Token (nur lesen – Rotieren würde bestehende Abos ungültig machen)
  const kalender = (await status(await request.get('/api/integrations/calendar-token'), 200, 'GET Kalender-Token')).data as {
    token: string
    feeds: { url: string }[]
  }
  expect(kalender.token.length).toBeGreaterThan(10)
  expect(kalender.feeds.length).toBeGreaterThan(0)

  // Vorschau
  await status(await request.get('/api/integrations/preview?endpoint=gibt-es-nicht'), 400, 'Vorschau ungültiger endpoint')
  await status(await request.get('/api/integrations/preview?endpoint=wartung-status'), 200, 'Vorschau Wartung')
  await status(await request.get('/api/integrations/preview?endpoint=vacations'), 200, 'Vorschau Urlaube')

  // API-Tokens: anlegen, auflisten, widerrufen
  await status(await request.post('/api/integrations/tokens', { data: { name: '  ' } }), 400, 'Token ohne Namen')
  await status(await request.post('/api/integrations/tokens', { data: { name: 'x'.repeat(101) } }), 400, 'Token Name zu lang')
  const token = (await status(
    await request.post('/api/integrations/tokens', { data: { name: unique('E2E') } }),
    201,
    'Token anlegen'
  )).data as { id: string; token: string }
  const tokens = (await status(await request.get('/api/integrations/tokens'), 200, 'Tokens auflisten')).data as { id: string }[]
  expect(tokens.some((t) => t.id === token.id)).toBe(true)
  await status(await request.delete('/api/integrations/tokens'), 400, 'Token widerrufen ohne id')
  await status(await request.delete(`/api/integrations/tokens?id=${token.id}`), 200, 'Token widerrufen')
  await status(await request.delete(`/api/integrations/tokens?id=${token.id}`), 404, 'Token erneut widerrufen')

  // Webhooks: anlegen, ändern, löschen (Test-Versand nur validiert – er schickte eine echte Anfrage)
  await status(await request.post('/api/integrations/webhooks', { data: { name: 'x' } }), 400, 'Webhook ohne url')
  await status(
    await request.post('/api/integrations/webhooks', { data: { name: 'x', url: 'http://hook.example.test' } }),
    400,
    'Webhook ohne https'
  )
  await status(
    await request.post('/api/integrations/webhooks', { data: { name: 'x', url: 'https://hook.example.test', enabled_events: 'alle' } }),
    400,
    'Webhook events kein Array'
  )
  const hook = (await status(
    await request.post('/api/integrations/webhooks', {
      data: { name: unique('Hook'), url: 'https://hook.example.test/e2e', enabled_events: ['gibt-es-nicht'] },
    }),
    201,
    'Webhook anlegen'
  )).data as { id: string; signing_secret: string; enabled_events: string[] }
  expect(hook.signing_secret).toBeTruthy()
  expect(hook.enabled_events).toEqual([])
  const hooks = (await status(await request.get('/api/integrations/webhooks'), 200, 'Webhooks auflisten')).data as { id: string }[]
  expect(hooks.some((h) => h.id === hook.id)).toBe(true)
  await status(await request.put('/api/integrations/webhooks', { data: { enabled: false } }), 400, 'Webhook ändern ohne id')
  await status(await request.put('/api/integrations/webhooks', { data: { id: hook.id, enabled: false } }), 200, 'Webhook ändern')
  await status(await request.patch('/api/integrations/webhooks', { data: { id: hook.id, action: 'senden' } }), 400, 'Webhook unbekannte Aktion')
  await status(await request.delete('/api/integrations/webhooks'), 400, 'Webhook löschen ohne id')
  await status(await request.delete(`/api/integrations/webhooks?id=${hook.id}`), 200, 'Webhook löschen')
  await status(await request.delete(`/api/integrations/webhooks?id=${hook.id}`), 404, 'Webhook erneut löschen')
})

test('Admin- und Releases-Routen nach Umstellung auf withAuth (#346)', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
    return text ? (JSON.parse(text) as { success?: boolean; data?: unknown; error?: string; warnings?: unknown }) : {}
  }

  // Releases: ohne GITHUB_TOKEN 503, sonst 200 – beides ist ein korrekter Zustand
  const releases = await request.get('/api/app/releases?page=abc')
  expect([200, 503], `GET Releases → ${releases.status()}`).toContain(releases.status())

  // Foto-Nachoptimierung: nur Probelauf (ein echter Lauf schriebe in R2)
  await status(await request.post('/api/admin/camping-fotos/reoptimize', { data: { dryRun: true, batchOffset: -1 } }), 400, 'Reoptimize ungültiger Offset')
  const probe = (await status(
    await request.post('/api/admin/camping-fotos/reoptimize', { data: { dryRun: true } }),
    200,
    'Reoptimize Probelauf'
  )).data as { dryRun: boolean; total: number }
  expect(probe.dryRun).toBe(true)

  // Export → Import als Probelauf (kein Schreiben)
  await status(await request.post('/api/admin/data-export', { data: { autoClosure: 'ja' } }), 400, 'Export autoClosure kein boolean')
  const exportiert = await status(
    await request.post('/api/admin/data-export', { data: { presets: ['referenceCore'] } }),
    200,
    'Export Stammdaten'
  )
  expect(exportiert.data).toBeTruthy()
  await status(await request.post('/api/admin/data-import', { data: { dryRun: true, bundle: 'kein Bundle' } }), 400, 'Import ungültiges Bundle')
  await status(
    await request.post('/api/admin/data-import', { data: { dryRun: true, bundle: exportiert.data } }),
    200,
    'Import Probelauf'
  )

  // R2-Einzeldateien
  await status(await request.get('/api/admin/data-backup/r2?key=../geheim'), 400, 'R2 GET ungültiger key')
  await status(await request.get(`/api/admin/data-backup/r2?key=${unique('e2e/fehlt')}.jpg`), 404, 'R2 GET unbekannte Datei')
  await status(
    await request.put(`/api/admin/data-backup/r2?key=${unique('e2e/ohne-bezug')}.jpg`, {
      data: Buffer.from('x'),
      headers: { 'Content-Type': 'image/jpeg' },
    }),
    409,
    'R2 PUT ohne Datensatz'
  )
})

test('Katalog-Bild-Proxy weist lokale und private Ziele ab', async ({ request }) => {
  const status = async (res: { status(): number; text(): Promise<string> }, expected: number, label: string) => {
    const text = await res.text()
    expect(res.status(), `${label} → ${res.status()}: ${text}`).toBe(expected)
  }
  const proxy = (url: string) =>
    request.get(`/api/transport-vehicles/katalog-image-proxy?url=${encodeURIComponent(url)}`)

  await status(await request.get('/api/transport-vehicles/katalog-image-proxy'), 400, 'ohne url')
  await status(await proxy('ftp://example.org/a.png'), 400, 'ftp')
  for (const ziel of ['http://localhost:3000/favicon.ico', 'http://127.0.0.1/a.png', 'http://169.254.169.254/latest', 'http://[::1]/a.png', 'http://192.168.1.1/a.png']) {
    await status(await proxy(ziel), 400, ziel)
  }
})

test('Fehlerantworten tragen einen festen Code (#347)', async ({ request }) => {
  const fehler = async (res: { status(): number; json(): Promise<unknown> }, status: number) => {
    expect(res.status()).toBe(status)
    return (await res.json()) as { success: boolean; code: string; error: string; fields?: { path: string }[] }
  }

  // ApiError aus requireUrlaubZugriff
  const unbekannt = await fehler(await request.get('/api/vacations/gibt-es-nicht'), 404)
  expect(unbekannt).toMatchObject({ success: false, code: 'not_found', error: 'Urlaub nicht gefunden' })

  // zod-Body mit Feldpfad
  const ungueltig = await fehler(await request.post('/api/main-categories', { data: { titel: '' } }), 400)
  expect(ungueltig.code).toBe('validation')
  expect(ungueltig.error).toBeTruthy()
  expect(ungueltig.fields?.map((f) => f.path)).toContain('titel')

  // Alt-Stelle (NextResponse.json mit festem Text) bekommt den Code aus dem Status
  const ohneParam = await fehler(await request.get('/api/vacations/transports'), 400)
  expect(ohneParam).toMatchObject({ success: false, code: 'validation' })
})

test('Routen ohne withAuth liefern ebenfalls einen festen Code (#347)', async ({ request, playwright, baseURL }) => {
  const fehler = async (res: { status(): number; json(): Promise<unknown> }, status: number) => {
    expect(res.status()).toBe(status)
    return (await res.json()) as { success: boolean; code: string; error: string }
  }

  // Mit Sitzung: Ersteinrichtung gesperrt, Einladung ohne Token, Overpass-Proxy mit ungültigen Koordinaten
  expect(await fehler(await request.post('/api/auth/bootstrap', { data: {} }), 400)).toMatchObject({
    success: false,
    code: 'conflict',
  })
  expect((await fehler(await request.get('/api/auth/accept-invite'), 400)).code).toBe('validation')
  expect((await fehler(await request.get('/api/pitch-orientation?lat=x&lng=y'), 400)).code).toBe('validation')

  const anonym = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  try {
    // Unbekanntes Konto – sperrt nicht den Test-Admin
    const login = await fehler(
      await anonym.post('/api/auth/login', { data: { email: 'niemand@example.test', password: 'falsch-123' } }),
      401
    )
    expect(login).toMatchObject({ success: false, code: 'invalid_credentials' })
    // Integrations-Token fehlt
    expect((await fehler(await anonym.get('/api/integrations/trip-status'), 401)).code).toBe('unauthorized')
    // requireSession (ohne D1) und requireAuth
    expect((await fehler(await anonym.get('/api/pitch-orientation?lat=1&lng=1'), 401)).code).toBe('unauthorized')
    expect((await fehler(await anonym.get('/api/vacations'), 401)).code).toBe('unauthorized')
  } finally {
    await anonym.dispose()
  }
})
