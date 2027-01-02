import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test'
import { ADMIN } from './helpers'

/**
 * #416: Isolation zwischen zwei Teams. Das E2E-Konto ist Inhaber von Team A (Bestand) und Team B.
 * In B entsteht je Ressource ein Datensatz; danach ruft der Test aus A heraus jede API-Route mit
 * dynamischem Segment (aus `src/app/api` gelesen, nicht von Hand gepflegt) mit den IDs aus B auf:
 * Jede Antwort muss 404 sein, und in B darf sich keine Zeile geändert haben.
 */
const TEAM_A = 'mandant_bestand'
const TEAM_B = 'e2e-iso-b'
const B_USER = 'e2e-iso-b-user'

/** Routen mit dynamischem Segment, die keine Teamdaten adressieren – mit Begründung */
const OHNE_TEAMDATEN: Record<string, string> = {
  '/api/feedback/mine/[id]': 'Meldungen gehören zum Konto, nicht zum Team',
  '/api/map-tiles/[source]/[z]/[x]/[y]': 'Kartenkacheln, keine Teamdaten',
  '/api/transport-vehicles/katalog/[id]/image': 'Fahrzeugkatalog ist für alle gleich',
}
/** Betriebsbereich: Team-ID im Pfad ist Absicht, Zugriff nur für Betreiber */
const NUR_BETREIBER = '/api/betrieb/'

const wrangler = () => join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js')
const wranglerEnv = () => ({ ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' })

/** `wrangler d1 execute` mit bis zu drei Versuchen – die lokale D1 ist gelegentlich kurz gesperrt */
function wranglerSql(args: string[]): string {
  for (let versuch = 1; ; versuch++) {
    try {
      return execFileSync(process.execPath, [wrangler(), 'd1', 'execute', 'camping-db-e2e', '--local', '--env', 'e2e', ...args], {
        stdio: ['ignore', 'pipe', 'inherit'],
        env: wranglerEnv(),
        maxBuffer: 64 * 1024 * 1024,
      }).toString()
    } catch (err) {
      if (versuch >= 3) throw err
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1_000)
    }
  }
}

function sql(command: string): void {
  wranglerSql(['--command', command])
}

/** Ergebnisse je Anweisung (mehrere durch `;` getrennt) */
function sqlAbfrage(query: string): Record<string, unknown>[][] {
  const out = wranglerSql(['--json', '--command', query])
  return (JSON.parse(out.slice(out.indexOf('['))) as { results: Record<string, unknown>[] }[]).map((r) => r.results)
}

/** Erste Spalte der ersten Zeile */
function sqlWert(query: string): string {
  const zeile = sqlAbfrage(query)[0]?.[0]
  expect(zeile, `keine Zeile für ${query}`).toBeTruthy()
  return String(Object.values(zeile as Record<string, unknown>)[0])
}

/** Alle Zeilen von Team B aus allen Tabellen mit `mandant_id` */
function schnappschussB(): string {
  const tabellen = sqlAbfrage(
    `SELECT m.name AS name FROM sqlite_master m JOIN pragma_table_info(m.name) p
     WHERE m.type = 'table' AND p.name = 'mandant_id' ORDER BY m.name`
  )[0]?.map((z) => String(z.name)) ?? []
  expect(tabellen.length).toBeGreaterThan(20)
  const zeilen = sqlAbfrage(tabellen.map((t) => `SELECT * FROM "${t}" WHERE mandant_id = '${TEAM_B}' ORDER BY rowid`).join('; '))
  return JSON.stringify(Object.fromEntries(tabellen.map((t, i) => [t, zeilen[i]])))
}

/** Alle Routen-Dateien mit dynamischem Segment, als URL-Muster (`/api/vacations/[id]`) samt Methoden */
function dynamischeRouten(): { muster: string; methoden: string[] }[] {
  const wurzel = join(process.cwd(), 'src', 'app')
  const ergebnis: { muster: string; methoden: string[] }[] = []
  const laufe = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const pfad = join(dir, name)
      if (statSync(pfad).isDirectory()) laufe(pfad)
      else if (name === 'route.ts') {
        const muster = '/' + relative(wurzel, dir).split(sep).join('/')
        if (!muster.includes('[')) continue
        const code = readFileSync(pfad, 'utf8')
        const methoden = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].filter((m) =>
          new RegExp(`export (const|async function) ${m}\\b`).test(code)
        )
        ergebnis.push({ muster, methoden })
      }
    }
  }
  laufe(join(wurzel, 'api'))
  return ergebnis.sort((a, b) => a.muster.localeCompare(b.muster))
}

async function idVon(res: APIResponse): Promise<string> {
  const text = await res.text()
  expect(res.ok(), `${res.url()} → ${res.status()} ${text}`).toBeTruthy()
  const json = JSON.parse(text) as { id?: string; data?: { id?: string } }
  const id = json.id ?? json.data?.id
  expect(id, `${res.url()}: keine id in ${text.slice(0, 200)}`).toBeTruthy()
  return id as string
}

/** IDs der Datensätze in Team B */
interface TeamBIds {
  platz: string
  urlaub: string
  stay: string
  liste: string
  kategorie: string
  eintrag: string
  vorlage: string
  faellig: string
  historie: string
  person: string
  opt: string
  rast: string
  fahrzeug: string
  medium: string
  messung: string
  ereignis: string
  platzFoto: string
  optFoto: string
  import: string
  email: string
  buchungsimport: string
}

async function wechsle(request: APIRequestContext, mandantId: string) {
  const res = await request.post('/api/auth/team-wechseln', { data: { mandantId } })
  expect(res.status(), await res.text()).toBe(200)
}

/** Team B mit dem E2E-Konto als Inhaber und einem zweiten Konto (B_USER) als Mitglied */
function teamBMitgliedschaften(): void {
  sql(`INSERT OR IGNORE INTO mandanten (id, name, onboarding_erledigt_am) VALUES ('${TEAM_B}', 'Isolation B', datetime('now'));
       INSERT OR IGNORE INTO mandant_mitglieder (user_id, mandant_id, rolle)
         SELECT id, '${TEAM_B}', 'owner' FROM users WHERE email = '${ADMIN.email}';
       INSERT OR IGNORE INTO users (id, email, password_hash, role) VALUES ('${B_USER}', 'iso-b@example.test', 'x', 'admin');
       INSERT OR IGNORE INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('${B_USER}', '${TEAM_B}', 'member');
       INSERT OR IGNORE INTO mandant_module (mandant_id, modul, aktiv) SELECT '${TEAM_B}', modul, 1 FROM mandant_module WHERE mandant_id = '${TEAM_A}';`)
  // OR IGNORE verschluckt Fehler – Mitgliedschaft des zweiten Kontos ausdrücklich prüfen
  expect(sqlWert(`SELECT rolle FROM mandant_mitglieder WHERE user_id = '${B_USER}' AND mandant_id = '${TEAM_B}'`)).toBe('member')
}

/** Datensätze in Team B anlegen; IDs je Ressource */
async function legeTeamBAn(request: APIRequestContext): Promise<TeamBIds> {
  teamBMitgliedschaften()
  await wechsle(request, TEAM_B)

  const b = {} as TeamBIds
  b.platz = await idVon(await request.post('/api/campingplaetze', { data: { name: 'B Platz', land: 'Deutschland', ort: 'Bdorf', platz_typ: 'Urlaubsplatz' } }))
  b.urlaub = await idVon(await request.post('/api/vacations', { data: { titel: 'B Urlaub', startdatum: '2027-07-01', enddatum: '2027-07-10', reiseziel_name: 'B' } }))
  const stays = await request.put('/api/vacations/campingplaetze', {
    data: { vacationId: b.urlaub, stays: [{ campingplatzId: b.platz, startDatum: '2027-07-01', endDatum: '2027-07-10' }] },
  })
  expect(stays.ok(), await stays.text()).toBeTruthy()
  b.stay = sqlWert(`SELECT id FROM urlaub_campingplaetze WHERE urlaub_id = '${b.urlaub}'`)
  b.liste = await idVon(await request.post('/api/checklisten', { data: { titel: 'B Liste' } }))
  b.kategorie = await idVon(await request.post(`/api/checklisten/${b.liste}/kategorien`, { data: { titel: 'B Kat' } }))
  b.eintrag = await idVon(await request.post(`/api/checklisten/${b.liste}/eintraege`, { data: { kategorieId: b.kategorie, text: 'B Eintrag' } }))
  b.vorlage = await idVon(await request.post('/api/faelligkeit-vorlagen', { data: { name: 'B Vorlage', kategorie: 'sonstiges', typ: 'intervall', intervall_einheit: 'monate', intervall_wert: 12 } }))
  b.faellig = await idVon(await request.post('/api/faelligkeiten', { data: { name: 'B Fällig', kategorie: 'sonstiges', typ: 'intervall', intervall_einheit: 'monate', intervall_wert: 12, letzte_erledigung_am: '2026-01-01' } }))
  b.historie = await idVon(await request.post(`/api/faelligkeiten/${b.faellig}/historie`, { data: { ereignis_typ: 'notiz', datum: '2026-02-01', notiz: 'B' } }))
  const gruppe = await idVon(await request.post('/api/mitreisenden-gruppen', { data: { name: 'B Haushalt' } }))
  b.person = await idVon(await request.post('/api/mitreisende', { data: { name: 'B Person', personentyp: 'erwachsen', gruppe_id: gruppe } }))
  b.opt = await idVon(await request.post('/api/optimierungen', { data: { titel: 'B Optimierung' } }))
  b.rast = await idVon(await request.post('/api/rastplaetze', { data: { name: 'B Rast', bewertung: 'empfehlung', kategorie: 'rastplatz', lat: 50, lng: 8 } }))
  b.fahrzeug = await idVon(await request.post('/api/transport-vehicles', { data: { name: 'B Fahrzeug', fahrzeugtyp: 'wohnwagen', eigengewicht: 1000, zul_gesamtgewicht: 1500 } }))
  b.medium = await idVon(await request.post('/api/verbrauch-medien', { data: { name: 'B Gas', einheit: 'kg', messmodus: 'abnahme' } }))
  const typ = sqlWert(`SELECT schluessel FROM verbrauch_medien WHERE id = '${b.medium}'`)
  b.messung = await idVon(await request.post('/api/verbrauch-messungen', { data: { typ, messdatum_start: '2026-01-01', wert_start: 10, einheit: 'kg' } }))
  const ereignis = await request.post(`/api/verbrauch-messungen/${b.messung}/ereignisse`, { data: { menge: 1, datum: '2026-01-05' } })
  expect(ereignis.ok(), await ereignis.text()).toBeTruthy()
  b.ereignis = sqlWert(`SELECT id FROM verbrauch_ereignisse WHERE messung_id = '${b.messung}'`)
  // Fotos und Importe ohne Upload direkt in der DB
  b.platzFoto = 'e2e-iso-b-platzfoto'
  b.optFoto = 'e2e-iso-b-optfoto'
  b.import = 'e2e-iso-b-import'
  b.email = 'e2e-iso-b-email'
  b.buchungsimport = 'e2e-iso-b-buchungsimport'
  sql(`INSERT OR IGNORE INTO campingplatz_fotos (id, campingplatz_id, source, r2_object_key, mandant_id) VALUES ('${b.platzFoto}', '${b.platz}', 'upload', 'm/${TEAM_B}/x.jpg', '${TEAM_B}');
       INSERT OR IGNORE INTO optimierungen_fotos (id, optimierung_id, sort_index, r2_object_key, mandant_id) VALUES ('${b.optFoto}', '${b.opt}', 0, 'm/${TEAM_B}/y.jpg', '${TEAM_B}');
       INSERT OR IGNORE INTO ausruestung_importe (id, undo_json, mandant_id) VALUES ('${b.import}', '{"neu":[],"aktualisiert":[]}', '${TEAM_B}');
       INSERT OR IGNORE INTO booking_import_pending (id, quelle, r2_object_key, mandant_id) VALUES ('${b.buchungsimport}', 'email_forward', 'm/${TEAM_B}/booking-eml/y.eml', '${TEAM_B}');
       INSERT OR IGNORE INTO urlaub_campingplatz_emails (id, stay_id, r2_object_key, mandant_id) VALUES ('${b.email}', '${b.stay}', 'm/${TEAM_B}/booking-eml/z.eml', '${TEAM_B}')`)
  expect(sqlWert(`SELECT COUNT(*) FROM campingplatz_fotos WHERE id = '${b.platzFoto}'`)).toBe('1')
  expect(sqlWert(`SELECT COUNT(*) FROM optimierungen_fotos WHERE id = '${b.optFoto}'`)).toBe('1')
  expect(sqlWert(`SELECT COUNT(*) FROM ausruestung_importe WHERE id = '${b.import}'`)).toBe('1')
  expect(sqlWert(`SELECT COUNT(*) FROM urlaub_campingplatz_emails WHERE id = '${b.email}'`)).toBe('1')
  return b
}

/** Muster → URL mit IDs aus B; offene `[…]` heißen: Route ohne Zuordnung */
function urlFuer(muster: string, b: TeamBIds): string {
  return muster
    .replace('/campingplaetze/fotos/[fotoId]', `/campingplaetze/fotos/${b.platzFoto}`)
    .replace('/optimierungen/fotos/[fotoId]', `/optimierungen/fotos/${b.optFoto}`)
    .replace('/campingplaetze/[id]', `/campingplaetze/${b.platz}`)
    .replace(/(\/campingplaetze\/[^/]+\/fotos)\/\[fotoId\]/, `$1/${b.platzFoto}`)
    .replace('/optimierungen/[id]', `/optimierungen/${b.opt}`)
    .replace(/(\/optimierungen\/[^/]+\/fotos)\/\[fotoId\]/, `$1/${b.optFoto}`)
    .replace('/checklisten/[id]', `/checklisten/${b.liste}`)
    .replace('[eintragId]', b.eintrag)
    .replace('[kategorieId]', b.kategorie)
    .replace('/import/[id]', `/import/${b.import}`)
    .replace('/faelligkeit-vorlagen/[id]', `/faelligkeit-vorlagen/${b.vorlage}`)
    .replace('/faelligkeiten/[id]', `/faelligkeiten/${b.faellig}`)
    .replace('[historieId]', b.historie)
    .replace('/mitreisende/[id]', `/mitreisende/${b.person}`)
    .replace('/rastplaetze/[id]', `/rastplaetze/${b.rast}`)
    .replace('/transport-vehicles/[id]', `/transport-vehicles/${b.fahrzeug}`)
    .replace('/users/[id]', `/users/${B_USER}`)
    .replace('/vacations/[id]', `/vacations/${b.urlaub}`)
    .replace('/stays/[id]', `/stays/${b.stay}`)
    .replace('/verbrauch-medien/[id]', `/verbrauch-medien/${b.medium}`)
    .replace('/verbrauch-messungen/[id]', `/verbrauch-messungen/${b.messung}`)
    .replace('[ereignisId]', b.ereignis)
    .replace('[emailId]', b.email)
    .replace('/booking-import/[id]', `/booking-import/${b.buchungsimport}`)
    .replace('/betrieb/mandanten/[id]', `/betrieb/mandanten/${TEAM_B}`)
    .replace('/mitglieder/[userId]', `/mitglieder/${B_USER}`)
}

/** Gültige Bodies, damit die Prüfung nicht schon an der Validierung (400) endet */
function bodyFuer(methode: string, muster: string, b: TeamBIds): Record<string, unknown> {
  const bodies: Record<string, Record<string, unknown>> = {
    'PATCH /api/campingplaetze/[id]/fotos/[fotoId]': { setCover: true },
    'POST /api/campingplaetze/[id]/fotos/reorder': { orderedIds: [b.platzFoto] },
    'PUT /api/checklisten/[id]': { titel: 'Von A geändert' },
    'POST /api/checklisten/[id]/eintraege': { kategorieId: b.kategorie, text: 'Von A' },
    'PUT /api/checklisten/[id]/eintraege/[eintragId]': { text: 'Von A geändert' },
    'PATCH /api/checklisten/[id]/eintraege/[eintragId]': { erledigt: true },
    'PUT /api/checklisten/[id]/eintraege/reorder': { updates: [{ id: b.eintrag, kategorie_id: b.kategorie, reihenfolge: 5 }] },
    'POST /api/checklisten/[id]/kategorien': { titel: 'Von A' },
    'PUT /api/checklisten/[id]/kategorien/[kategorieId]': { titel: 'Von A geändert' },
    'PUT /api/checklisten/[id]/kategorien/reorder': { orderedIds: [b.kategorie] },
    'PUT /api/faelligkeit-vorlagen/[id]': { name: 'Von A geändert' },
    'POST /api/faelligkeiten/[id]/erinnern': { ab: '2026-03-01' },
    'POST /api/faelligkeiten/[id]/historie': { ereignis_typ: 'notiz', datum: '2026-03-01', notiz: 'Von A' },
    'PUT /api/optimierungen/[id]': { titel: 'Von A geändert' },
    'PUT /api/users/[id]/role': { role: 'admin' },
    'POST /api/verbrauch-messungen/[id]/ereignisse': { menge: 2, datum: '2026-01-06' },
  }
  return bodies[`${methode} ${muster}`] ?? {}
}

// Übrige Specs sehen das E2E-Konto wieder nur in Team A (sonst z. B. Teamwechsler sichtbar)
test.afterAll(() => {
  sql(`DELETE FROM mandant_mitglieder WHERE mandant_id = '${TEAM_B}'; UPDATE users SET letzter_mandant_id = NULL`)
})

test('Aus Team A sind Daten von Team B über keine ID-Route erreichbar', async ({ request }) => {
  test.setTimeout(300_000)
  const b = await legeTeamBAn(request)
  const vorher = schnappschussB()

  await wechsle(request, TEAM_A)
  const abweichungen: string[] = []
  for (const { muster, methoden } of dynamischeRouten()) {
    if (OHNE_TEAMDATEN[muster]) continue
    const url = urlFuer(muster, b)
    expect(url, `Route ${muster} hat keine Zuordnung im Isolationstest – IDs aus Team B ergänzen`).not.toContain('[')
    const erwartet = muster.startsWith(NUR_BETREIBER) ? 403 : 404
    for (const methode of methoden) {
      const res = await request.fetch(url, { method: methode, data: methode === 'GET' ? undefined : bodyFuer(methode, muster, b) })
      if (res.status() !== erwartet) {
        abweichungen.push(`${methode} ${muster} → ${res.status()} ${(await res.text()).slice(0, 160)}`)
      }
    }
  }
  expect(abweichungen, `Erwartet 404 (Betrieb: 403):\n${abweichungen.join('\n')}`).toEqual([])
  // Keine Zeile von B verändert, angelegt oder gelöscht
  expect(schnappschussB()).toBe(vorher)
})

test('Gesperrtes Team: keine Daten, kein Wechsel hinein, Wechsel heraus möglich', async ({ request }) => {
  await wechsle(request, TEAM_B)
  sql(`UPDATE mandanten SET status = 'gesperrt' WHERE id = '${TEAM_B}'`)
  try {
    // Schon im Team: jede Datenroute gesperrt
    const daten = await request.get('/api/vacations')
    expect(daten.status(), await daten.text()).toBe(403)
    expect(((await daten.json()) as { code: string }).code).toBe('tenant_locked')
    // Heraus geht, wieder hinein nicht
    await wechsle(request, TEAM_A)
    const hinein = await request.post('/api/auth/team-wechseln', { data: { mandantId: TEAM_B } })
    expect(hinein.status(), await hinein.text()).toBe(403)
    expect(((await hinein.json()) as { code: string }).code).toBe('tenant_locked')
    const me = (await (await request.get('/api/auth/me')).json()) as { user: { mandant: { id: string } } }
    expect(me.user.mandant.id).toBe(TEAM_A)
  } finally {
    sql(`UPDATE mandanten SET status = 'aktiv' WHERE id = '${TEAM_B}'`)
  }
})

test('Mitglied im eigenen Haushalt sieht nur Urlaube mit Teilnahme', async ({ request, playwright, baseURL }) => {
  const haushalt = await idVon(await request.post('/api/mitreisenden-gruppen', { data: { name: 'Haushalt Isolation' } }))
  const person = await idVon(await request.post('/api/mitreisende', { data: { name: 'Iso Mitglied', personentyp: 'erwachsen', gruppe_id: haushalt } }))
  const mitTeilnahme = await idVon(await request.post('/api/vacations', { data: { titel: 'Iso mit Teilnahme', startdatum: '2027-08-01', enddatum: '2027-08-05', reiseziel_name: 'X' } }))
  const ohneTeilnahme = await idVon(await request.post('/api/vacations', { data: { titel: 'Iso ohne Teilnahme', startdatum: '2027-09-01', enddatum: '2027-09-05', reiseziel_name: 'Y' } }))
  const teilnahme = await request.put('/api/mitreisende', { data: { vacationId: mitTeilnahme, mitreisendeIds: [person] } })
  expect(teilnahme.ok(), await teilnahme.text()).toBeTruthy()
  const einladung = await request.post('/api/auth/invite', { data: { mitreisenderId: person, role: 'member' } })
  const token = ((await einladung.json()) as { token?: string; data?: { token?: string } })
  const einladungsToken = token.token ?? token.data?.token
  expect(einladungsToken, JSON.stringify(token)).toBeTruthy()

  const mitglied = await playwright.request.newContext({ baseURL })
  try {
    const konto = await mitglied.post('/api/auth/accept-invite', {
      data: { token: einladungsToken, email: `iso-mitglied-${Date.now().toString(36)}@example.test`, password: 'iso-mitglied-passwort-123' },
    })
    expect(konto.status(), await konto.text()).toBe(200)

    const liste = (await (await mitglied.get('/api/vacations')).json()) as { data: { id: string }[] }
    const ids = liste.data.map((u) => u.id)
    expect(ids).toContain(mitTeilnahme)
    expect(ids).not.toContain(ohneTeilnahme)
    expect((await mitglied.get(`/api/vacations/${mitTeilnahme}`)).status()).toBe(200)
    expect((await mitglied.get(`/api/vacations/${ohneTeilnahme}`)).status()).toBe(404)
    expect((await mitglied.get(`/api/packing-items?vacationId=${ohneTeilnahme}`)).status()).toBe(404)
  } finally {
    await mitglied.dispose()
  }
})

/** Integrations-Token, Kalender-Token und ein Urlaub im aktiven Team */
async function integrationImTeam(request: APIRequestContext, titel: string) {
  const urlaub = await idVon(
    await request.post('/api/vacations', { data: { titel, startdatum: '2027-10-01', enddatum: '2027-10-05', reiseziel_name: titel } })
  )
  const token = await request.post('/api/integrations/tokens', { data: { name: `${titel} Token` } })
  expect(token.status(), await token.text()).toBe(201)
  const kalender = await request.get('/api/integrations/calendar-token')
  expect(kalender.ok(), await kalender.text()).toBeTruthy()
  return {
    urlaub,
    bearer: { Authorization: `Bearer ${((await token.json()) as { data: { token: string } }).data.token}` },
    kalenderToken: ((await kalender.json()) as { data: { token: string } }).data.token,
  }
}

test('Integrations-Token und Kalender liefern nur Daten des eigenen Teams', async ({ request }) => {
  teamBMitgliedschaften()
  await wechsle(request, TEAM_B)
  const b = await integrationImTeam(request, 'Iso B Kalender')
  await wechsle(request, TEAM_A)
  const a = await integrationImTeam(request, 'Iso A Kalender')

  // Urlaubsliste für Home Assistant: je Token nur das eigene Team
  for (const [eigen, fremd, titel, fremdTitel] of [
    [a, b, 'Iso A Kalender', 'Iso B Kalender'],
    [b, a, 'Iso B Kalender', 'Iso A Kalender'],
  ] as const) {
    const liste = await request.get('/api/integrations/vacations', { headers: eigen.bearer })
    expect(liste.ok(), await liste.text()).toBeTruthy()
    const titelListe = ((await liste.json()) as { data: { vacations: { titel: string }[] } }).data.vacations.map((v) => v.titel)
    expect(titelListe).toContain(titel)
    expect(titelListe).not.toContain(fremdTitel)
    // Fremder Urlaub über den Token: wie unbekannt
    const status = await request.get(`/api/integrations/trip-status?vacationId=${fremd.urlaub}`, { headers: eigen.bearer })
    expect(status.status(), await status.text()).toBe(404)

    // Kalender-Abo: nur Termine des eigenen Teams
    const ics = await request.get(`/api/integrations/calendar.ics?token=${eigen.kalenderToken}&view=summary`)
    expect(ics.ok(), await ics.text()).toBeTruthy()
    const text = await ics.text()
    expect(text).toContain(titel)
    expect(text).not.toContain(fremdTitel)
  }
})

test('Mitglied entfernt keine Einträge anderer Haushalte', async ({ request, playwright, baseURL }) => {
  const eigenerHaushalt = await idVon(await request.post('/api/mitreisenden-gruppen', { data: { name: 'Haushalt Eigen' } }))
  const andererHaushalt = await idVon(await request.post('/api/mitreisenden-gruppen', { data: { name: 'Haushalt Andere' } }))
  const ich = await idVon(await request.post('/api/mitreisende', { data: { name: 'Iso Ich', personentyp: 'erwachsen', gruppe_id: eigenerHaushalt } }))
  const andere = await idVon(await request.post('/api/mitreisende', { data: { name: 'Iso Andere', personentyp: 'erwachsen', gruppe_id: andererHaushalt } }))
  const urlaub = await idVon(await request.post('/api/vacations', { data: { titel: 'Iso Haushalte', startdatum: '2027-11-01', enddatum: '2027-11-05', reiseziel_name: 'Z' } }))
  const teilnahme = await request.put('/api/mitreisende', { data: { vacationId: urlaub, mitreisendeIds: [ich, andere] } })
  expect(teilnahme.ok(), await teilnahme.text()).toBeTruthy()

  const haupt = await idVon(await request.post('/api/main-categories', { data: { titel: `Iso Haupt ${Date.now().toString(36)}` } }))
  const kategorie = await idVon(await request.post('/api/categories', { data: { titel: 'Iso Kat', hauptkategorieId: haupt } }))
  for (const [was, person] of [['Iso eigener Eintrag', ich], ['Iso fremder Eintrag', andere]] as const) {
    const res = await request.post('/api/packing-items', { data: { vacationId: urlaub, temporary: true, was, kategorieId: kategorie, mitreisende: [person] } })
    expect(res.status(), await res.text()).toBe(201)
  }
  const eintraege = ((await (await request.get(`/api/packing-items?vacationId=${urlaub}`)).json()) as {
    data: { id: string; was: string }[]
  }).data
  const idVonEintrag = (was: string) => eintraege.find((e) => e.was === was)?.id as string
  // Temporäre Einträge liegen in einer eigenen Tabelle – Bestand über die Liste des Admins prüfen
  const vorhanden = async () =>
    ((await (await request.get(`/api/packing-items?vacationId=${urlaub}`)).json()) as { data: { id: string }[] }).data.map((e) => e.id)
  const eigen = idVonEintrag('Iso eigener Eintrag')
  const fremd = idVonEintrag('Iso fremder Eintrag')
  expect(eigen && fremd, JSON.stringify(eintraege.map((e) => e.was))).toBeTruthy()

  const einladung = (await (await request.post('/api/auth/invite', { data: { mitreisenderId: ich, role: 'member' } })).json()) as {
    token?: string
    data?: { token?: string }
  }
  const mitglied = await playwright.request.newContext({ baseURL })
  try {
    const konto = await mitglied.post('/api/auth/accept-invite', {
      data: { token: einladung.token ?? einladung.data?.token, email: `iso-haushalt-${Date.now().toString(36)}@example.test`, password: 'iso-haushalt-passwort-123' },
    })
    expect(konto.status(), await konto.text()).toBe(200)

    const einzeln = await mitglied.delete(`/api/packing-items?id=${fremd}`)
    expect(einzeln.status(), await einzeln.text()).toBe(403)
    const batch = await mitglied.post('/api/packing-items/batch-delete', { data: { vacationId: urlaub, itemIds: [eigen, fremd] } })
    expect(batch.status(), await batch.text()).toBe(403)
    expect(await vorhanden()).toEqual(expect.arrayContaining([eigen, fremd]))

    // Eigener Eintrag geht
    const eigenWeg = await mitglied.delete(`/api/packing-items?id=${eigen}`)
    expect(eigenWeg.status(), await eigenWeg.text()).toBe(200)
    const danach = await vorhanden()
    expect(danach).toContain(fremd)
    expect(danach).not.toContain(eigen)
  } finally {
    await mitglied.dispose()
  }
})
