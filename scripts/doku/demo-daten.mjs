#!/usr/bin/env node
/**
 * Demo-Daten für die Screenshots im Nutzerhandbuch (`docs/handbuch/`).
 *
 * Schreibt nur in die lokale E2E-D1/-R2 (Wrangler-Umgebung `e2e`), nie in die Dev- oder Produktions-DB.
 * Alle Personen, Plätze, Buchungen und Beträge sind erfunden. Ablauf: `scripts/doku/README.md`.
 */
import { execFileSync } from 'node:child_process'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPlatformProxy } from 'wrangler'
import { DEMO_LOGIN } from './server.mjs'

const hier = dirname(fileURLToPath(import.meta.url))
const wurzel = join(hier, '..', '..')
execFileSync(process.execPath, [join(wurzel, 'e2e', 'prepare-db.mjs')], { cwd: wurzel, stdio: 'inherit' })

const { env, dispose } = await getPlatformProxy({ environment: 'e2e' })
const db = env.DB
const TEAM = 'mandant_bestand'
const anweisungen = []

/** Zeile vormerken; `mandant_id` hat in allen Tabellen das Demo-Team als Vorgabe. */
function neu(tabelle, zeile) {
  const spalten = Object.keys(zeile)
  anweisungen.push(
    db
      .prepare(`INSERT INTO ${tabelle} (${spalten.join(', ')}) VALUES (${spalten.map(() => '?').join(', ')})`)
      .bind(...Object.values(zeile).map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)))
  )
  return zeile.id
}

// --- Team, Haushalt, Personen -------------------------------------------------------------------
anweisungen.push(db.prepare(`UPDATE mandanten SET name = 'Familie Sommer' WHERE id = ?`).bind(TEAM))
neu('mitreisenden_gruppe', { id: 'hh', name: 'Familie Sommer', ist_standard_familie: 1, urlaub_standard_mitnehmen: 1 })
const PERSONEN = [
  { id: 'katrin', name: 'Katrin', farbe: 'hsl(103, 45%, 21%)', personentyp: 'erwachsen', koerpergewicht: 66 },
  { id: 'henrik', name: 'Henrik', farbe: 'hsl(220, 55%, 42%)', personentyp: 'erwachsen', koerpergewicht: 82 },
  { id: 'lotte', name: 'Lotte', farbe: 'hsl(340, 55%, 52%)', personentyp: 'kind', koerpergewicht: 32 },
  { id: 'theo', name: 'Theo', farbe: 'hsl(28, 80%, 52%)', personentyp: 'kind', koerpergewicht: 21 },
]
for (const p of PERSONEN) neu('mitreisende', { ...p, gruppe_id: 'hh', is_default_member: 1 })
for (const kind of ['lotte', 'theo'])
  neu('mitreisende_berechtigungen', { mitreisender_id: kind, berechtigung: 'gepackt_erfordert_elternkontrolle' })

const HEIMAT = [51.3127, 9.4797]
const salz = randomBytes(16)
const passwortHash = `100000:${salz.toString('hex')}:${pbkdf2Sync(DEMO_LOGIN.password, salz, 100_000, 32, 'sha256').toString('hex')}`
neu('users', {
  id: 'u-katrin',
  email: DEMO_LOGIN.email,
  password_hash: passwortHash,
  role: 'system_admin',
  mitreisender_id: 'katrin',
  heimat_adresse: 'Kassel',
  heimat_lat: HEIMAT[0],
  heimat_lng: HEIMAT[1],
  letzter_mandant_id: TEAM,
})
neu('mandant_mitglieder', { user_id: 'u-katrin', mandant_id: TEAM, rolle: 'owner', mitreisender_id: 'katrin' })

// --- Fahrzeuge ----------------------------------------------------------------------------------
const fahrzeug = (z) => neu('transportmittel', { urlaub_standard: 1, gruppe_id: 'hh', ...z })
fahrzeug({ id: 'auto', name: 'Kombi', zul_gesamtgewicht: 2150, eigengewicht: 1610, icon: 'car', fahrzeugtyp: 'auto' })
fahrzeug({
  id: 'ww', name: 'Wohnwagen', zul_gesamtgewicht: 1500, eigengewicht: 1165, icon: 'caravan', fahrzeugtyp: 'wohnwagen',
  baujahr: 2019, laenge_m: 5.7, breite_m: 2.3, laenge_aufbau_m: 5.7, laenge_gesamt_m: 7.2, fest_installiert_mitrechnen: 1,
})
fahrzeug({
  id: 'box', name: 'Dachbox', zul_gesamtgewicht: 75, eigengewicht: 15, max_traglast: 60, icon: 'package',
  fahrzeugtyp: 'dachbox', traeger_transport_id: 'auto',
})
neu('transportmittel_festgewicht_manuell', { id: 'fg1', transport_id: 'ww', titel: 'Mover und Batterie', gewicht: 41 })

// --- Ausrüstung ---------------------------------------------------------------------------------
const TAGS = [['sommer', 'Sommer', '#d9822b'], ['strand', 'Strand', '#2b8a9e'], ['berge', 'Berge', '#4c7a3a'], ['regen', 'Regen', '#5b6b7b']]
neu('tag_kategorien', { id: 'tk', titel: 'Reiseart', reihenfolge: 1 })
TAGS.forEach(([id, titel, farbe], i) => neu('tags', { id, titel, farbe, tag_kategorie_id: 'tk', reihenfolge: i }))

const PRO_TAG = (max) => JSON.stringify({ typ: 'pro_tag', proTag: 1, reserve: 2, max, kind: { reserve: 3, max: max + 2 } })
/**
 * Aufbau je Eintrag: [Name, Stückgewicht kg, Anzahl, Fahrzeug, Optionen]
 * Optionen: p = je Person ('alle' oder Liste), s = Status, t = Tags, ab = erst am Abreisetag, regel = Mengenregel,
 *           fehlt = nicht auf der aktuellen Packliste, offen = noch nicht gepackt, std = Standard
 */
const AUSRUESTUNG = {
  'Wohnen & Technik': {
    Wohnwagen: [
      ['Gasflasche 11 kg (Alu)', 16.5, 1, 'ww'], ['Stützplatten', 0.6, 4, 'ww'], ['Auffahrkeile', 1.1, 2, 'ww'],
      ['Feuerlöscher', 1.9, 1, 'ww', { s: 'Fest Installiert' }], ['Kurbel für Stützen', 0.8, 1, 'ww', { s: 'Immer gepackt' }],
      ['Deichselschloss', 2.1, 1, 'ww', { s: 'Immer gepackt' }], ['Wasserwaage', 0.2, 1, 'ww'],
    ],
    'Vorzelt & Markise': [
      ['Sonnensegel', 6.8, 1, 'ww', { t: ['sommer'] }], ['Vorzelt', 28, 1, 'ww', { offen: 1 }], ['Heringe und Abspannleinen', 3.4, 1, 'ww'],
      ['Vorzeltteppich', 7.5, 1, 'ww', { offen: 1 }], ['Gummihammer', 0.9, 1, 'ww'],
    ],
    Strom: [
      ['CEE-Kabel 25 m', 4.2, 1, 'ww'], ['Adapter Schuko auf CEE', 0.3, 1, 'ww'], ['Mehrfachsteckdose', 0.5, 1, 'ww'],
      ['Lichterkette', 0.4, 1, 'ww', { offen: 1 }], ['Powerbank', 0.4, 2, 'auto', { offen: 1 }],
    ],
    Wasser: [
      ['Wasserschlauch 15 m', 1.9, 1, 'ww'], ['Gießkanne', 0.6, 1, 'ww'], ['Abwassertank', 3.2, 1, 'ww'], ['Hahnadapter-Set', 0.2, 1, 'ww'],
    ],
    Möbel: [
      ['Campingtisch', 7.2, 1, 'ww'], ['Campingstühle', 4.6, 4, 'ww'], ['Relaxsessel', 5.1, 2, 'ww', { fehlt: 1 }],
      ['Hängematte', 1.3, 1, 'box', { t: ['sommer'], offen: 1 }],
    ],
    Werkzeug: [['Werkzeugtasche', 3.8, 1, 'ww', { s: 'Immer gepackt' }], ['Akkuschrauber', 1.4, 1, 'ww'], ['Panzertape', 0.3, 1, 'ww']],
  },
  Küche: {
    'Kochen & Grillen': [
      ['Topfset', 3.1, 1, 'ww'], ['Pfanne', 1.1, 1, 'ww'], ['Gasgrill', 11.5, 1, 'ww'], ['Feuerschale', 9.2, 1, 'ww', { fehlt: 1 }],
      ['Omnia-Backofen', 1.5, 1, 'ww', { offen: 1 }], ['Espressokocher', 0.6, 1, 'ww', { ab: 1 }],
    ],
    'Geschirr & Besteck': [
      ['Teller tief und flach', 0.3, 8, 'ww'], ['Becher', 0.12, 6, 'ww'], ['Besteckkasten', 1.6, 1, 'ww'], ['Schneidebrett', 0.4, 2, 'ww'],
    ],
    Abwasch: [['Faltbare Spülschüssel', 0.8, 1, 'ww'], ['Geschirrtücher', 0.1, 4, 'ww', { offen: 1 }], ['Spülmittel', 0.5, 1, 'ww', { offen: 1 }]],
    Lebensmittel: [
      ['Kaffee', 0.5, 2, 'ww', { offen: 1 }], ['Nudeln und Tomatensoße', 2.4, 1, 'ww', { offen: 1 }],
      ['Kühlbox mit Verpflegung', 9.5, 1, 'auto', { ab: 1 }], ['Getränke für die Fahrt', 6, 1, 'auto', { ab: 1 }],
    ],
  },
  Kleidung: {
    'Für jeden Tag': [
      ['T-Shirts', 0.18, 10, 'ww', { p: 'alle', regel: PRO_TAG(10) }], ['Unterwäsche', 0.06, 10, 'ww', { p: 'alle', regel: PRO_TAG(10) }],
      ['Socken', 0.06, 10, 'ww', { p: 'alle', regel: PRO_TAG(10) }], ['Kurze Hosen', 0.25, 4, 'ww', { p: 'alle', t: ['sommer'] }],
      ['Pullover', 0.5, 2, 'ww', { p: 'alle' }], ['Schlafanzug', 0.35, 1, 'ww', { p: 'alle', ab: 1 }],
    ],
    'Regen & Berge': [
      ['Regenjacke', 0.45, 1, 'ww', { p: 'alle', t: ['regen', 'berge'] }], ['Wanderschuhe', 1.1, 1, 'ww', { p: 'alle', t: ['berge'] }],
      ['Matschhose', 0.4, 1, 'ww', { p: ['lotte', 'theo'], t: ['regen'] }],
    ],
    Baden: [
      ['Badesachen', 0.2, 2, 'ww', { p: 'alle', t: ['sommer', 'strand'] }], ['Badehandtuch', 0.35, 1, 'ww', { p: 'alle', t: ['strand'] }],
      ['Sonnenhut', 0.1, 1, 'auto', { p: 'alle', t: ['sommer'] }],
    ],
  },
  Kinder: {
    Spielen: [
      ['Kuscheltier', 0.2, 1, 'auto', { p: ['lotte', 'theo'], ab: 1 }], ['Malsachen', 0.9, 1, 'auto', { p: ['lotte', 'theo'], vor: ['lotte'] }],
      ['Bücher', 0.4, 3, 'auto', { p: ['lotte', 'theo'], vor: ['lotte', 'theo'] }], ['Schwimmflügel', 0.2, 1, 'ww', { p: ['theo'], t: ['strand'] }],
    ],
    Draußen: [
      ['Laufrad', 4.1, 1, 'box', { p: ['theo'] }], ['Roller', 4.4, 1, 'box', { p: ['lotte'], vor: ['lotte'] }], ['Taschenlampe', 0.1, 1, 'ww', { p: ['lotte', 'theo'] }],
      ['Kescher und Eimer', 0.6, 1, 'box', { t: ['strand'] }],
    ],
  },
  Freizeit: {
    'Am Wasser': [
      ['Strandmuschel', 2.2, 1, 'box', { t: ['strand'] }], ['SUP-Board', 11.8, 1, 'box', { t: ['strand'] }], ['Sonnenschirm', 2.9, 1, 'box', { t: ['sommer', 'strand'], fehlt: 1 }],
    ],
    Unterwegs: [
      ['Wanderrucksack', 1.4, 2, 'auto', { t: ['berge'] }], ['Fernglas', 0.7, 1, 'auto', { t: ['berge'] }], ['Kartenspiele', 0.3, 1, 'ww', { offen: 1 }],
      ['Spielesammlung', 1.2, 1, 'ww'],
    ],
  },
  'Bad & Apotheke': {
    Bad: [
      ['Kulturtasche', 0.9, 1, 'ww', { p: 'alle', ab: 1 }], ['Sonnencreme', 0.3, 2, 'auto', { t: ['sommer'], offen: 1 }],
      ['Sanitärflüssigkeit', 1.6, 1, 'ww'], ['Toilettenpapier', 0.9, 1, 'ww'],
    ],
    Reiseapotheke: [['Pflaster und Verbandszeug', 0.6, 1, 'auto'], ['Zeckenzange', 0.02, 1, 'auto'], ['Fiebersaft', 0.2, 1, 'auto', { offen: 1 }], ['Mückenspray', 0.2, 1, 'auto', { offen: 1 }]],
  },
  Dokumente: {
    Papiere: [
      ['Ausweise', 0.05, 1, 'auto', { p: 'alle', ab: 1 }], ['Fahrzeugpapiere Gespann', 0.1, 1, 'auto', { ab: 1 }], ['Campingkarte', 0.01, 1, 'auto'],
    ],
  },
}

const HERBST = { id: 'v-herbst26', start: '2026-10-10', end: '2026-10-17' }
const REISE = { id: 'v-sommer26', start: '2026-07-18', end: '2026-08-01' }
const alleIds = PERSONEN.map((p) => p.id)
neu('urlaube', { id: REISE.id, titel: 'Sommer an See und Bergen', startdatum: REISE.start, abfahrtdatum: REISE.start, enddatum: REISE.end, reiseziel_name: 'Bodensee und Allgäu', land_region: 'DE' })
neu('packlisten', { id: 'pl', urlaub_id: REISE.id })

const gegenstaende = new Map()
let nr = 0
let hauptNr = 0
for (const [haupt, kategorien] of Object.entries(AUSRUESTUNG)) {
  const hk = neu('hauptkategorien', { id: `hk${++hauptNr}`, titel: haupt, reihenfolge: hauptNr })
  let katNr = 0
  for (const [titel, liste] of Object.entries(kategorien)) {
    const kat = neu('kategorien', { id: `${hk}k${++katNr}`, titel, hauptkategorie_id: hk, reihenfolge: katNr })
    for (const [was, gewicht, anzahl, transport, o = {}] of liste) {
      const id = `g${++nr}`
      gegenstaende.set(was, id)
      const personen = o.p === 'alle' ? alleIds : o.p
      neu('ausruestungsgegenstaende', {
        id, was, kategorie_id: kat, transport_id: transport, einzelgewicht: gewicht, standard_anzahl: anzahl,
        status: o.s ?? 'Normal', mitreisenden_typ: !o.p ? 'pauschal' : o.p === 'alle' ? 'alle' : 'ausgewaehlte',
        is_standard: !o.t && !o.fehlt, erst_abreisetag_gepackt: !!o.ab, mengenregel: o.regel,
      })
      if (Array.isArray(o.p)) for (const m of o.p) neu('ausruestungsgegenstaende_standard_mitreisende', { gegenstand_id: id, mitreisender_id: m })
      for (const tag of o.t ?? []) neu('ausruestungsgegenstaende_tags', { gegenstand_id: id, tag_id: tag })
      if (o.fehlt || o.s === 'Fest Installiert') continue

      const gepackt = !o.offen && !o.ab
      neu('packlisten_eintraege', { id: `e${nr}`, packliste_id: 'pl', gegenstand_id: id, anzahl, gepackt: gepackt && !personen, transport_id: transport })
      for (const m of personen ?? []) {
        const vorgemerkt = o.vor?.includes(m) ?? false
        // Henrik packt wie immer zuletzt
        const fertig = gepackt && !vorgemerkt && !(m === 'henrik' && nr % 2 === 0) && !(m === 'theo' && nr % 3 === 0)
        neu('packlisten_eintrag_mitreisende', {
          packlisten_eintrag_id: `e${nr}`, mitreisender_id: m, gepackt: fertig, gepackt_vorgemerkt: vorgemerkt,
          anzahl: o.regel && ['lotte', 'theo'].includes(m) ? anzahl + 2 : anzahl, transport_id: transport,
        })
      }
    }
  }
}
// Nur für diese Reise, ohne Eintrag in der Ausrüstung
neu('packlisten_eintraege_temporaer', { id: 't1', packliste_id: 'pl', was: 'Geburtstagsgeschenk für Lotte', kategorie_id: 'hk5k2', anzahl: 1, einzelgewicht: 0.8, transport_id: 'auto' })
neu('ausruestung_alternativgruppen', { id: 'alt', titel: 'Grillen', genau_eines: 1 })
;['Gasgrill', 'Feuerschale'].forEach((was, i) =>
  neu('ausruestung_alternativgruppe_items', { gruppe_id: 'alt', gegenstand_id: gegenstaende.get(was), option_index: i })
)

// --- Campingplätze (erfunden) mit Fotos ---------------------------------------------------------
const platz = (z) => neu('campingplaetze', { platz_typ: 'Urlaubsplatz', land: 'DE', aufwunschliste: 1, ...z })
const liste = (...punkte) => JSON.stringify(punkte)
platz({
  id: 'bodensee', name: 'Seecamping Weidenufer', ort: 'Bodensee', adresse: 'Uferweg, Bodensee', bundesland: 'Baden-Württemberg', lat: 47.666, lng: 9.356, top_favorit: 1,
  pros: liste('Eigener Badestrand mit flachem Einstieg', 'Große Weiden, viel Schatten', 'Brötchen ab 7:30 Uhr', 'Schiffsanleger zu Fuß erreichbar'),
  cons: liste('Uferplätze früh ausgebucht', 'Wenig Netz in den hinteren Reihen'),
  platzplan_url: 'https://example.com/platzplan.pdf', oeffnungszeiten: 'April bis Oktober',
})
platz({
  id: 'allgaeu', name: 'Bergsee-Camping Lechwiese', ort: 'Allgäu', adresse: 'Am See, Ostallgäu', bundesland: 'Bayern', lat: 47.619, lng: 10.742, top_favorit: 1,
  pros: liste('Alpenblick vom Stellplatz', 'Radweg rund um den See', 'Großer Spielplatz'), cons: liste('Abends schnell kühl'),
  oeffnungszeiten: 'Ganzjährig',
})
platz({
  id: 'tauber', name: 'Camping Mühlwiese', ort: 'Taubertal', bundesland: 'Bayern', lat: 49.3806, lng: 10.165, platz_typ: 'Durchreise',
  pros: liste('Gespann kann angekuppelt bleiben', 'Nah an der Autobahn'), cons: liste('Kleines Waschhaus'),
})
platz({
  id: 'schweden', name: 'Skärvikens Camping', ort: 'Bohuslän', land: 'SE', lat: 58.36, lng: 11.41, top_favorit: 1,
  pros: liste('Klippen und Badebucht direkt am Platz', 'Sehr ruhig nach Mittsommer'), cons: liste('Lange Anreise'),
})
platz({
  id: 'nordsee', name: 'Dünencamping Wattblick', ort: 'Nordsee', bundesland: 'Schleswig-Holstein', lat: 54.313, lng: 8.63,
  pros: liste('Zum Strand über den Deich', 'Windgeschützte Hecken'), cons: liste('Bei Regen weiche Plätze'),
})
platz({ id: 'wunsch', name: 'Waldcamping Tannengrund', ort: 'Schwarzwald', bundesland: 'Baden-Württemberg', lat: 48.3, lng: 8.2 })

const FOTOS = {
  bodensee: ['bodensee-segel', 'bodensee-baeume', 'bodensee-schilf'],
  allgaeu: ['forggensee-alpen', 'forggensee-spiegelung', 'forggensee-ufer'],
  schweden: ['schweden-wiese', 'schweden-vorzelt'],
}
for (const [cp, namen] of Object.entries(FOTOS))
  for (const [i, name] of namen.entries()) {
    const key = `m/${TEAM}/cp/${cp}/${name}.jpg`
    await env.CAMPING_PHOTOS.put(key, readFileSync(join(hier, 'fotos', `${name}.jpg`)), { httpMetadata: { contentType: 'image/jpeg' } })
    neu('campingplatz_fotos', { id: `f-${name}`, campingplatz_id: cp, sort_index: i, is_cover: i === 0, source: 'upload', r2_object_key: key, content_type: 'image/jpeg' })
  }

// --- Fahrstrecken (OSRM/OpenStreetMap, vorab berechnet – kein Google-Schlüssel nötig) -------------
const routen = JSON.parse(readFileSync(join(hier, 'routen.json'), 'utf8'))
const jetzt = '2026-07-14 08:00:00'
const cache = (r) => ({ distance_km: Math.round(r.km), duration_min: Math.round(r.min), provider: 'google', encoded_polyline: r.poly, updated_at: jetzt })
for (const [cp, zurueck] of [['tauber', 'tauber-heim'], ['bodensee', 'boden-heim'], ['allgaeu', 'allgaeu-heim'], ['nordsee', 'nordsee-heim'], ['schweden', 'schweden-heim']]) {
  const hin = routen[`heim-${{ bodensee: 'boden' }[cp] ?? cp}`]
  neu('campingplatz_routen_cache', { user_id: 'u-katrin', campingplatz_id: cp, ...cache(hin), return_encoded_polyline: routen[zurueck].poly })
}
neu('campingplatz_routen_cache', { user_id: 'u-katrin', campingplatz_id: 'wunsch', distance_km: 412, duration_min: 268, provider: 'google', updated_at: jetzt })
neu('campingplatz_segment_routen_cache', { from_campingplatz_id: 'tauber', to_campingplatz_id: 'bodensee', ...cache(routen['tauber-boden']) })
neu('campingplatz_segment_routen_cache', { from_campingplatz_id: 'bodensee', to_campingplatz_id: 'allgaeu', ...cache(routen['boden-allgaeu']) })

/** Punkt auf der Strecke (Anteil 0–1), damit Rastplätze an der Route liegen */
function punktAuf(poly, anteil) {
  const punkte = []
  let i = 0
  let lat = 0
  let lng = 0
  const wert = () => {
    let e = 0
    let s = 0
    let b
    do {
      b = poly.charCodeAt(i++) - 63
      e |= (b & 31) << s
      s += 5
    } while (b >= 32)
    return e & 1 ? ~(e >> 1) : e >> 1
  }
  while (i < poly.length) punkte.push([(lat += wert()) / 1e5, (lng += wert()) / 1e5])
  return punkte[Math.round(anteil * (punkte.length - 1))]
}
const RAST = [
  ['heim-tauber', 0.35, 'Rasthof Rhönblick', 'rastplatz', 'empfehlung', ['sauber', 'wohnwagen_parkplatz', 'spielplatz'], 'Gespannplätze hinten links, Spielplatz mit Blick auf die Parkreihe.'],
  ['heim-tauber', 0.7, 'Autohof Mainschleife', 'autohof', 'empfehlung', ['fruehstueck', 'wc_dusche', 'günstig'], 'Gutes Frühstück bis 11 Uhr.'],
  ['tauber-boden', 0.45, 'Parkplatz Hohe Linde', 'parkplatz', 'empfehlung', ['ruhig', 'wohnwagen_parkplatz'], 'Ruhig, Tische im Schatten.'],
  ['tauber-boden', 0.72, 'Tankstelle Talgrund', 'tankstelle', 'no_go', ['teuer', 'wenig_platz'], 'Mit Gespann kaum zu wenden.'],
  ['allgaeu-heim', 0.4, 'Rasthof Taubergrund', 'rastplatz', 'empfehlung', ['sauber', 'wohnwagen_parkplatz'], null],
]
RAST.forEach(([strecke, anteil, name, kategorie, bewertung, merkmale, bemerkungen], i) => {
  const [lat, lng] = punktAuf(routen[strecke].poly, anteil)
  neu('rastplaetze', { id: `r${i}`, name, kategorie, bewertung, merkmale: JSON.stringify(merkmale), bemerkungen, lat, lng, land: 'DE', bundesland: lat > 50.2 ? 'Hessen' : 'Bayern', entdeckt_am: '2025-07-12' })
})

// --- Urlaube und Aufenthalte --------------------------------------------------------------------
const mitnehmen = (urlaub) => {
  for (const m of alleIds) neu('urlaub_mitreisende', { urlaub_id: urlaub, mitreisender_id: m, transport_id: 'auto' })
  for (const t of ['auto', 'ww', 'box']) neu('urlaub_transportmittel', { urlaub_id: urlaub, transport_id: t })
}
mitnehmen(REISE.id)
const aufenthalt = (urlaub, i, cp, von, bis, z = {}) =>
  neu('urlaub_campingplaetze', { id: `${urlaub}-${i}`, urlaub_id: urlaub, campingplatz_id: cp, start_datum: von, end_datum: bis, sort_index: i, ...z })
aufenthalt(REISE.id, 0, 'tauber', '2026-07-18', '2026-07-19', { buchungsstatus: 'gebucht', platznummer: '12', preis_gesamt: 42, checkin_zeit: '15:00', checkout_zeit: '11:00' })
aufenthalt(REISE.id, 1, 'bodensee', '2026-07-19', '2026-07-26', {
  buchungsstatus: 'bezahlt', platznummer: 'U 27', buchungsnummer: 'WU-26-0418', preis_gesamt: 486.5, anzahlung_betrag: 486.5,
  checkin_zeit: '14:00', checkout_zeit: '11:00', zugangscode: '2468', unterkunftstyp: 'Uferplatz mit Strom, 100 m²', buchungsdatum: '2026-01-11',
  stellplatz_lat: 47.666, stellplatz_lng: 9.356, wohnwagen_heading_deg: 60,
})
aufenthalt(REISE.id, 2, 'allgaeu', '2026-07-26', '2026-08-01', {
  buchungsstatus: 'gebucht', platznummer: '84', buchungsnummer: 'LW-10932', preis_gesamt: 372, anzahlung_betrag: 100,
  restzahlung_faellig_am: '2026-07-22', checkin_zeit: '14:00', checkout_zeit: '11:00', unterkunftstyp: 'Komfortplatz mit Wasser', buchungsdatum: '2026-02-02',
  stellplatz_lat: 47.6352, stellplatz_lng: 10.7375, wohnwagen_heading_deg: 60,
})
const FRUEHER = [
  ['v-pf24', 'Pfingsten am See', '2024-05-18', '2024-05-26', 'bodensee'], ['v-so24', 'Schweden zum ersten Mal', '2024-07-06', '2024-07-20', 'schweden'],
  ['v-he24', 'Herbst an der Nordsee', '2024-10-12', '2024-10-19', 'nordsee'], ['v-os25', 'Ostern im Allgäu', '2025-04-12', '2025-04-21', 'allgaeu'],
  ['v-pf25', 'Langes Wochenende am See', '2025-06-06', '2025-06-10', 'bodensee'], ['v-so25', 'Schären und Klippen', '2025-07-12', '2025-07-27', 'schweden'],
  ['v-os26', 'Ostern an der Nordsee', '2026-03-28', '2026-04-05', 'nordsee'], ['v-pf26', 'Pfingsten in den Bergen', '2026-05-22', '2026-05-31', 'allgaeu'],
]
const HERBSTURLAUB = [HERBST.id, 'Herbst an der Nordsee', HERBST.start, HERBST.end, 'nordsee']
for (const [id, titel, von, bis, cp] of [...FRUEHER, HERBSTURLAUB]) {
  neu('urlaube', { id, titel, startdatum: von, abfahrtdatum: von, enddatum: bis, reiseziel_name: titel })
  mitnehmen(id)
  aufenthalt(id, 0, cp, von, bis, { buchungsstatus: id === HERBST.id ? 'angefragt' : 'bezahlt' })
}

// --- Buchungsmails ------------------------------------------------------------------------------
const mail = (von, betreff, datum, html) =>
  [`From: ${von}`, 'To: camping@example.com', `Subject: =?utf-8?B?${Buffer.from(betreff).toString('base64')}?=`, `Date: ${datum}`,
    'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(html).toString('base64')].join('\r\n')
const bestaetigung = (platzname, zeilen) => `<div style="font-family:Arial,sans-serif;max-width:560px;color:#222">
<h2 style="color:#2b6b7f">${platzname}</h2><p>Hallo Katrin,</p><p>vielen Dank für eure Buchung. Wir freuen uns auf euch!</p>
<table cellpadding="6" style="border-collapse:collapse">${zeilen.map(([a, b]) => `<tr><td style="border-bottom:1px solid #ddd;color:#666">${a}</td><td style="border-bottom:1px solid #ddd"><b>${b}</b></td></tr>`).join('')}</table>
<p>Der Code für die Schranke gilt ab dem Anreisetag. Bitte meldet euch bis 20 Uhr an der Rezeption.</p><p>Viele Grüße<br>Euer Team vom Platz</p></div>`
const BETREFF_SEE = 'Buchungsbestätigung Uferplatz U 27'
await env.CAMPING_PHOTOS.put(`m/${TEAM}/booking-eml/see.eml`, mail('Seecamping Weidenufer <info@example.com>', BETREFF_SEE, 'Sun, 11 Jan 2026 10:12:00 +0100',
  bestaetigung('Seecamping Weidenufer', [['Buchungsnummer', 'WU-26-0418'], ['Zeitraum', '19.07.2026 – 26.07.2026'], ['Platz', 'U 27, Uferplatz mit Strom'], ['Personen', '2 Erwachsene, 2 Kinder'], ['Gesamtpreis', '486,50 €']])))
neu('urlaub_campingplatz_emails', { id: 'm1', stay_id: `${REISE.id}-1`, email_typ: 'buchungsbestaetigung', betreff: BETREFF_SEE, absender: 'info@example.com', empfangen_am: '2026-01-11T09:12:00Z', inhalt_text: 'Vielen Dank für eure Buchung.', r2_object_key: `m/${TEAM}/booking-eml/see.eml` })
neu('booking_import_pending', {
  id: 'p1', quelle: 'email_forward', betreff: 'Eure Buchung im Herbst ist bestätigt', absender: 'buchung@example.com', empfangen_am: '2026-07-14T16:20:00Z',
  inhalt_text: 'Dünencamping Wattblick\nBuchungsnummer: DW-5512\nAnreise 10.10.2026, Abreise 17.10.2026\nPlatz 31\nGesamtpreis 214,00 EUR',
  vorgeschlagener_urlaub_id: HERBST.id,
  parsed_fields_json: JSON.stringify({ campingplatz_name: 'Dünencamping Wattblick', campingplatz_ort: 'Nordsee', buchungsnummer: 'DW-5512', platznummer: '31', start_datum: HERBST.start, end_datum: HERBST.end, preis_gesamt: 214, waehrung: 'EUR', anzahlung_betrag: 50, restzahlung_faellig_am: '2026-09-10', buchungsstatus: 'gebucht', email_typ: 'buchungsbestaetigung' }),
})

// --- Wartung, Verbrauch, Checklisten, Optimierungen, Vorschläge -----------------------------------
const faellig = (id, name, kategorie, naechste, z = {}) =>
  neu('faelligkeiten', { id, name, kategorie, typ: 'intervall', intervall_einheit: 'jahre', intervall_wert: 2, letzte_erledigung_am: `${Number(naechste.slice(0, 4)) - (z.intervall_wert ?? 2)}${naechste.slice(4)}`, naechste_faelligkeit: naechste, transport_id: 'ww', ...z })
faellig('w1', 'Gasprüfung Wohnwagen', 'sicherheit', '2026-08-10', { sicherheitsrelevant: 1 })
faellig('w2', 'Dichtigkeitsprüfung', 'fahrzeug', '2026-07-31', { intervall_wert: 1 })
faellig('w3', 'Hauptuntersuchung Wohnwagen', 'fahrzeug', '2027-04-30', { intervall_rhythmus: 'monatsende' })
faellig('w4', 'Feuerlöscher prüfen', 'sicherheit', '2027-03-15', { sicherheitsrelevant: 1, equipment_id: gegenstaende.get('Feuerlöscher'), transport_id: null })
faellig('w5', 'Gasschlauch tauschen', 'sicherheit', '2031-05-01', { intervall_wert: 10, sicherheitsrelevant: 1 })
faellig('w6', 'Reifen Wohnwagen', 'fahrzeug', '2028-03-01', { intervall_wert: 6 })
neu('faelligkeiten_historie', { id: 'wh1', faelligkeit_id: 'w3', ereignis_typ: 'erledigt', datum: '2025-04-16', notiz: 'Ohne Mängel' })
neu('faelligkeiten_historie', { id: 'wh2', faelligkeit_id: 'w1', ereignis_typ: 'erledigt', datum: '2024-08-10' })

neu('verbrauch_medien', { id: 'gas', schluessel: 'gas', name: 'Gas', einheit: 'kg', messmodus: 'abnahme', label_wert_start: 'Gewicht Anfang', label_wert_ende: 'Gewicht Ende', sort_order: 10 })
neu('verbrauch_medien', { id: 'strom', schluessel: 'strom', name: 'Strom', einheit: 'kWh', messmodus: 'zunahme', label_wert_start: 'Zählerstand Anfang', label_wert_ende: 'Zählerstand Ende', sort_order: 40 })
neu('verbrauch_medien_ausruestung', { medium_id: 'gas', equipment_id: gegenstaende.get('Gasflasche 11 kg (Alu)') })
const GAS = [3.4, 5.2, 4.9, 6.1, 1.4, 5.0, 6.3, 5.1]
const STROM = [18, 27, 34, 41, 7, 31, 38, 29]
FRUEHER.forEach(([urlaub, , von, bis], i) => {
  const tage = (Date.parse(bis) - Date.parse(von)) / 864e5 + 1
  const messung = (typ, einheit, start, ende) => neu('verbrauch_messungen', {
    id: `${typ}${i}`, typ, urlaub_id: urlaub, messdatum_start: von, messdatum_ende: bis, wert_start: start, wert_ende: ende, einheit,
    verbrauch_gesamt: Math.round(Math.abs(start - ende) * 10) / 10, verbrauch_pro_tag: Math.round((Math.abs(start - ende) / tage) * 100) / 100,
  })
  messung('gas', 'kg', 16.5, Math.round((16.5 - GAS[i]) * 10) / 10)
  messung('strom', 'kWh', 1000 + i * 100, 1000 + i * 100 + STROM[i])
})
neu('verbrauch_messungen', { id: 'gas-jetzt', typ: 'gas', urlaub_id: REISE.id, messdatum_start: '2026-07-14', wert_start: 13.8, einheit: 'kg' })

const CHECKLISTEN = [
  ['Abfahrt mit dem Wohnwagen', 'abfahrt', {
    Innen: ['Fenster und Dachluken schließen', 'Kühlschrank verriegeln', 'Schränke und Schubladen sichern', 'Gas abdrehen'],
    Außen: ['Stützen hochkurbeln', 'Strom und Wasser trennen', 'Trittstufe einladen', 'Vorzelt trocken verpacken'],
    Ankuppeln: ['Kupplung eingerastet, Anzeige grün', 'Abreißseil einhängen', 'Stecker verbinden, Licht prüfen', 'Handbremse lösen', 'Stützrad hoch und fest'],
  }],
  ['Ankunft auf dem Platz', 'ankunft', { Aufbauen: ['Stellplatz nach der Sonne ausrichten', 'Wohnwagen ausnivellieren', 'Stützen herunterkurbeln', 'Strom anschließen', 'Gas öffnen'], Danach: ['An der Rezeption anmelden', 'Zählerstand notieren'] }],
  ['Wohnwagen einwintern', 'einwintern', { Wasser: ['Tank und Boiler entleeren', 'Hähne offen lassen'], Innen: ['Polster aufstellen', 'Entfeuchter aufstellen'] }],
]
CHECKLISTEN.forEach(([titel, anlass, kategorien], c) => {
  neu('checklisten', { id: `c${c}`, titel, reihenfolge: c, hub_anlass: anlass })
  Object.entries(kategorien).forEach(([kat, texte], k) => {
    neu('checklisten_kategorien', { id: `c${c}k${k}`, checklist_id: `c${c}`, titel: kat, reihenfolge: k })
    texte.forEach((text, e) => neu('checklisten_eintraege', { id: `c${c}k${k}e${e}`, checklist_id: `c${c}`, kategorie_id: `c${c}k${k}`, text, reihenfolge: e, erledigt: c === 0 && (k === 0 || (k === 1 && e < 2)) }))
  })
})

const IDEEN = [
  ['Zweite Steckdose im Vorzelt', 'geplant', 'hoch', 'naechster_urlaub', '2026-10-03', 'Außensteckdose mit Klappdeckel, Kabelweg durch den Gaskasten prüfen.'],
  ['Regal für die Heckgarage bauen', 'in_arbeit', 'mittel', 'saisonstart', '2027-03-21', 'Multiplex 9 mm, zwei Böden. Maße stehen auf dem Foto.'],
  ['Kürzerer Wasserschlauch zum Kanister', 'idee', 'niedrig', 'irgendwann', null, null],
  ['Leiseres Stützrad', 'idee', 'mittel', 'irgendwann', null, 'Vom Nachbarn in Schweden empfohlen.'],
  ['Verdunkelung im Kinderbett', 'erledigt', 'mittel', 'irgendwann', null, null],
]
IDEEN.forEach(([titel, status, prioritaet, faelligkeit_modus, faellig_am, notiz], i) =>
  neu('optimierungen', { id: `o${i}`, titel, status, prioritaet, faelligkeit_modus, faellig_am, notiz, reihenfolge: i })
)

const vorschlag = (id, kind, titel, begruendung, payload, z = {}) =>
  neu('smart_vorschlaege', { id, kind, titel, begruendung, payload_json: JSON.stringify(payload), fingerprint: id, ...z })
vorschlag('s1', 'packing_add', 'Sonnenschirm mitnehmen?', 'War bei 4 von 5 Sommerreisen dabei, fehlt aber auf der aktuellen Packliste.',
  { was: 'Sonnenschirm', gegenstand_id: gegenstaende.get('Sonnenschirm'), vacation_id: REISE.id, vacation_titel: 'Sommer an See und Bergen', seasons: ['sommer'] },
  { kontext_typ: 'vacation', kontext_id: REISE.id })
vorschlag('s2', 'temp_promote', 'Bollerwagen in die Ausrüstung?', '3× nur temporär auf einer Packliste. Als Ausrüstung ist er künftig gleich mit Gewicht dabei.', { was: 'Bollerwagen' })
vorschlag('s3', 'xor_candidate', 'Hängematte oder Relaxsessel', 'In 7 von 8 Reisen war nur eines von beiden dabei.',
  { names: ['Hängematte', 'Relaxsessel'], ids: [gegenstaende.get('Hängematte'), gegenstaende.get('Relaxsessel')] })

for (let i = 0; i < anweisungen.length; i += 100) await db.batch(anweisungen.slice(i, i + 100))
console.log(`[doku] ${anweisungen.length} Zeilen Demo-Daten angelegt, ${gegenstaende.size} Gegenstände`)
await dispose()
