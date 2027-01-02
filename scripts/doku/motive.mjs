/** Was fotografiert wird: Seite, Gerät, Zeitpunkt der Demo-Reise und nötige Klicks. */

/** Drei Tage vor der Abfahrt, erster Reisetag unterwegs, mitten im Urlaub */
export const ZEITEN = {
  vorher: '2026-07-15T10:00:00+02:00',
  anreise: '2026-07-18T11:30:00+02:00',
  urlaub: '2026-07-22T09:15:00+02:00',
}
const REISE = 'v-sommer26'
const motiv = (name, geraet, zeit, pfad, extra = {}) => ({ name, geraet, zeit, pfad, ...extra })

/** Packprofil wählen (am Smartphone in der Schublade) und Kategorie-Reiter öffnen */
const profilUndReiter = (profil, reiter) => async (page) => {
  const schublade = page.getByRole('button', { name: 'Packprofil', exact: true })
  const mobil = await schublade.isVisible()
  if (mobil) await schublade.click()
  await page.getByRole('button', { name: profil }).last().click()
  if (mobil) await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: reiter }).click()
}

/** Gegenstand suchen und über das Menü seiner Zeile bearbeiten */
const gegenstandBearbeiten = (was) => async (page) => {
  await page.getByPlaceholder(/such/i).fill(was)
  const zeile = page.locator('div.group', { hasText: was }).first()
  // Am PC erscheint das Menü beim Mouseover
  await zeile.hover()
  await zeile.getByRole('button', { name: /aktionen|menü/i }).last().click()
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  await page.getByRole('dialog').waitFor()
}

/** Halt an der Demo-Strecke: Ortssuche mit erfundenem Rasthof beantworten, damit Google nicht gefragt wird */
async function rastOrte({ page, kontext }) {
  await kontext.setGeolocation({ latitude: 50.05, longitude: 9.95 })
  await page.route('**/api/places/nearby', (r) =>
    r.fulfill({ json: { success: true, data: [{ placeId: 'demo', name: 'Rasthof Saaleblick', address: 'Autobahn A7, Fahrtrichtung Süden', ort: null, land: 'DE', bundesland: 'Bayern', lat: 50.05, lng: 9.95, kategorie: 'rastplatz' }] } })
  )
}

export const MOTIVE = [
  motiv('heute-pc', 'pc', 'vorher', '/'),
  motiv('heute-handy', 'handy', 'vorher', '/'),
  motiv('heute-unterwegs-handy', 'handy', 'urlaub', '/'),
  motiv('packliste-pc', 'pc', 'vorher', `/packliste?vacation=${REISE}`, { aktion: profilUndReiter(/^Alle/, 'Küche') }),
  motiv('packliste-handy', 'handy', 'vorher', `/packliste?vacation=${REISE}`, { aktion: profilUndReiter(/^Alle/, 'Kleidung') }),
  motiv('packstatus-pc', 'pc', 'vorher', `/pack-status?vacation=${REISE}`),
  motiv('packstatus-handy', 'handy', 'vorher', `/pack-status?vacation=${REISE}`),
  motiv('reiseplan-pc', 'pc', 'urlaub', `/urlaube/${REISE}`, { warten: 3000 }),
  motiv('reiseplan-handy', 'handy', 'urlaub', `/urlaube/${REISE}`),
  motiv('buchung-handy', 'handy', 'vorher', `/urlaube/${REISE}?auswahl=station:${REISE}-2&tab=buchung`),
  motiv('buchungsmail-pc', 'pc', 'vorher', `/urlaube/${REISE}?auswahl=station:${REISE}-1&tab=emails`, { warten: 1500, aktion: (p) => p.getByRole('button', { name: /Buchungsbestätigung/ }).first().click() }),
  motiv('abschnitt-pc', 'pc', 'vorher', `/urlaube/${REISE}`, { warten: 2500, aktion: (p) => p.getByText('Anreise').first().click() }),
  motiv('packprofil-handy', 'handy', 'vorher', `/packliste?vacation=${REISE}`, { aktion: (p) => p.getByRole('button', { name: 'Packprofil', exact: true }).click() }),
  motiv('packliste-kind-handy', 'handy', 'vorher', `/packliste?vacation=${REISE}`, { aktion: profilUndReiter(/Lotte/, 'Kinder') }),
  motiv('rast-handy', 'handy', 'anreise', '/', { vorher: rastOrte, aktion: (p) => p.getByRole('button', { name: 'Ich mache gerade Rast' }).click() }),
  motiv('import-pc', 'pc', 'vorher', '/urlaube', { warten: 1500, aktion: (p) => p.getByRole('button', { name: 'Jetzt prüfen' }).click() }),
  motiv('module-pc', 'pc', 'vorher', '/einstellungen/module'),
  motiv('urlaube-pc', 'pc', 'vorher', '/urlaube'),
  motiv('urlaube-handy', 'handy', 'vorher', '/urlaube'),
  motiv('urlaube-anlegen-pc', 'pc', 'vorher', `/urlaube/${REISE}`, {
    warten: 1500,
    aktion: async (p) => {
      await p.getByRole('button', { name: 'Weitere Aktionen' }).first().click()
      await p.getByRole('menuitem', { name: 'Bearbeiten' }).click()
      // Urlaub und Platznamen kommen nach dem Öffnen
      await p.getByRole('dialog').getByText('Camping Mühlwiese').first().waitFor()
      await p.getByText('Unbekannter Campingplatz').first().waitFor({ state: 'detached' })
      // Fahrzeuge laden zuletzt
      await p.getByRole('dialog').getByRole('button', { name: /^Fahrzeuge/ }).filter({ hasNotText: 'geladen' }).waitFor()
    },
  }),
  motiv('sonne-pc', 'pc', 'urlaub', `/tools/sonnen-ausrichtung?mode=planung&stayId=${REISE}-2`, { warten: 6000 }),
  motiv('sonne-handy', 'handy', 'urlaub', `/tools/sonnen-ausrichtung?mode=planung&stayId=${REISE}-2`, { warten: 6000 }),
  motiv('campingplaetze-pc', 'pc', 'vorher', '/campingplaetze'),
  motiv('campingplatz-pc', 'pc', 'vorher', '/campingplaetze/bodensee', { warten: 2500 }),
  motiv('campingplatz-handy', 'handy', 'vorher', '/campingplaetze/allgaeu', { warten: 2000 }),
  motiv('rastplaetze-handy', 'handy', 'vorher', '/rastplaetze'),
  motiv('ausruestung-pc', 'pc', 'vorher', '/ausruestung'),
  motiv('ausruestung-bearbeiten-handy', 'handy', 'vorher', '/ausruestung', { warten: 1000, aktion: gegenstandBearbeiten('T-Shirts') }),
  motiv('ausruestung-menge-pc', 'pc', 'vorher', '/ausruestung', {
    warten: 1000,
    aktion: async (p) => {
      await gegenstandBearbeiten('T-Shirts')(p)
      await p.getByRole('dialog').getByRole('button', { name: /^Menge/ }).first().click()
    },
  }),
  motiv('ausruestung-auswahl-pc', 'pc', 'vorher', '/ausruestung', {
    warten: 1000,
    aktion: async (p) => {
      await p.getByRole('button', { name: 'Weitere Aktionen', exact: true }).first().click()
      await p.getByRole('menuitem', { name: 'Mehrere auswählen' }).click()
      for (const was of ['CEE-Kabel 25 m', 'Mehrfachsteckdose', 'Lichterkette']) {
        await p.getByRole('button', { name: `${was} auswählen`, exact: true }).click()
      }
    },
  }),
  motiv('ausruestung-fahrzeug-pc', 'pc', 'vorher', '/einstellungen/transportmittel', {
    warten: 1500,
    aktion: async (p) => {
      // vorletztes Fahrzeug = Wohnwagen
      await p.getByRole('button', { name: 'Weitere Aktionen' }).nth(-2).click()
      await p.getByRole('menuitem', { name: 'Bearbeiten' }).click()
    },
  }),
  motiv('checkliste-handy', 'handy', 'vorher', '/tools/checklisten?id=c0'),
  motiv('wartung-pc', 'pc', 'vorher', '/tools/wartung'),
  motiv('wartung-handy', 'handy', 'vorher', '/tools/wartung'),
  motiv('wartung-anlegen-handy', 'handy', 'vorher', '/tools/wartung?neu=1&transport=ww', { warten: 1500 }),
  motiv('verbrauch-pc', 'pc', 'vorher', '/tools/verbrauch', { warten: 2000 }),
  motiv('verbrauch-handy', 'handy', 'vorher', '/tools/verbrauch', { warten: 2000 }),
  motiv('verbrauch-messung-handy', 'handy', 'vorher', '/tools/verbrauch', {
    warten: 1500,
    aktion: async (p) => {
      await p.getByRole('button', { name: 'Auffüllung' }).first().click()
      await p.getByPlaceholder('z. B. 11 kg').fill('11')
    },
  }),
  motiv('optimierungen-handy', 'handy', 'vorher', '/tools/optimierungen'),
  motiv('vorschlaege-handy', 'handy', 'vorher', '/tools/vorschlaege'),
  motiv('drucken-pc', 'pc', 'vorher', `/packliste/druck?urlaub=${REISE}`),
  // zuletzt, weil das gewählte Design in der Sitzung bleibt
  motiv('heute-dunkel-handy', 'handy', 'vorher', '/', { vorher: ({ page }) => page.addInitScript(() => localStorage.setItem('theme', 'dark')) }),
]
