// Regeln für den Handbuch-Abgleich: Welche Dateien ändern sichtbares Verhalten, welches Kapitel und
// welche Screenshots gehören dazu? Reine Funktionen ohne Git/GitHub – Aufruf in abgleich.mjs.

/**
 * App-Bereiche. Der erste passende Eintrag gewinnt, Spezielles steht deshalb vor Allgemeinem.
 * `motive` sind Namensanfänge aus scripts/doku/motive.mjs. Beides prüft handbuch-abgleich.test.ts.
 * @type {{ name: string, pfade: RegExp, kapitel: string[], motive: string[] }[]}
 */
export const BEREICHE = [
  {
    name: 'Einrichtung und Einstellungen',
    pfade:
      /^src\/(app\/(einrichtung|einladung|bootstrap|login|passwort-|konfiguration|profil|integrationen|datensicherung|mitreisende|einstellungen\/(?!standort|verbrauch-medien|wartung-vorlagen|kategorien|tags))|components\/(einrichtung|einstellungen|integrationen|config-|onboarding|push-|home-address|travelers-|mitreisende-|team-|modul-|passwort-|pwa-|offline-))/,
    kapitel: ['einrichten'],
    motive: ['module-'],
  },
  {
    name: 'Rastplätze',
    pfade: /^src\/(app\/(rastplaetze|einstellungen\/standort)|components\/(rast|reise-|segment-rast))/,
    kapitel: ['reise'],
    motive: ['rast-', 'rastplaetze-'],
  },
  {
    name: 'Heute',
    pfade: /^src\/(app\/page\.tsx|components\/heute)/,
    kapitel: ['reise'],
    motive: ['heute-'],
  },
  {
    name: 'Pack-Status',
    pfade: /^src\/(app\/pack-status|components\/pack-status)/,
    kapitel: ['packen'],
    motive: ['packstatus-'],
  },
  {
    name: 'Packliste',
    pfade:
      /^src\/(app\/packliste|components\/(pack|print-|pauschal-|mengen-|bulk-packing|add-single-item|mark-all|temp-promote|admin-fremde))/,
    kapitel: ['packen'],
    motive: ['packliste-', 'packprofil-', 'drucken-'],
  },
  {
    name: 'Buchungsmails',
    pfade: /^src\/(app\/buchung-import|components\/(buchungsmail|booking-import|mail-|stay-email))/,
    kapitel: ['reise'],
    motive: ['buchungsmail-', 'import-'],
  },
  {
    name: 'Urlaube und Reiseplan',
    pfade:
      /^src\/(app\/urlaube|components\/(urlaub|travel-timeline|trip-|stay-|leg-|vacation-|booking-|camping-stay|restzahlung))/,
    kapitel: ['reise'],
    motive: ['urlaube-', 'reiseplan-', 'buchung-', 'abschnitt-'],
  },
  {
    name: 'Sonnen-Ausrichtung',
    pfade: /^src\/(app\/tools\/sonnen|components\/sonnen)/,
    kapitel: ['am-platz'],
    motive: ['sonne-'],
  },
  {
    name: 'Campingplätze',
    pfade: /^src\/(app\/campingplaetze|components\/campingpl)/,
    kapitel: ['am-platz'],
    motive: ['campingplaetze-', 'campingplatz-'],
  },
  {
    name: 'Ausrüstung',
    pfade:
      /^src\/(app\/(ausruestung|kategorien|tags|transportmittel|einstellungen\/(kategorien|tags))|components\/(equipment|category-|tag-|transportmittel))/,
    kapitel: ['ausruestung-und-technik'],
    motive: ['ausruestung-'],
  },
  {
    name: 'Checklisten',
    pfade: /^src\/(app\/tools\/checklisten|components\/checklisten)/,
    kapitel: ['ausruestung-und-technik'],
    motive: ['checkliste-'],
  },
  {
    name: 'Wartung',
    pfade: /^src\/(app\/(tools\/wartung|wartung|einstellungen\/wartung-vorlagen)|components\/(wartung|faelligkeit))/,
    kapitel: ['ausruestung-und-technik'],
    motive: ['wartung-'],
  },
  {
    name: 'Verbrauch',
    pfade: /^src\/(app\/(tools\/verbrauch|verbrauch-medien|einstellungen\/verbrauch-medien)|components\/verbrauch)/,
    kapitel: ['ausruestung-und-technik'],
    motive: ['verbrauch-'],
  },
  {
    name: 'Optimierungen und Vorschläge',
    pfade: /^src\/(app\/tools\/(optimierungen|vorschlaege)|components\/(optimierung|smart-suggestion))/,
    kapitel: ['ausruestung-und-technik'],
    motive: ['optimierungen-', 'vorschlaege-'],
  },
]

/** Alles, was in mehreren Bereichen steckt (Seitenrahmen, Navigation, gemeinsame Bausteine, Texte) */
export const OHNE_BEREICH = 'Bereich unklar'

/** Seiten und Bausteine, die im Handbuch nicht vorkommen: Betreiber, Hilfe selbst, Ladezustände, ui-Grundbausteine */
const NICHT_IM_HANDBUCH =
  /^src\/(app\/(api|betrieb|hilfe|datenschutz)\/|components\/(betrieb|hilfe|ui)\/)|-skeleton\.tsx$|\.test\.tsx$|(^|\/)(apple-icon|error|layout)\.tsx$/

const normal = (datei) => datei.replace(/\\/g, '/')

/** Ändert die Datei etwas, das im Handbuch stehen könnte? @param {string} datei */
export function istOberflaeche(datei) {
  const d = normal(datei)
  if (d === 'messages/de.json') return true
  return /^src\/(app|components)\/.+\.tsx$/.test(d) && !NICHT_IM_HANDBUCH.test(d)
}

/** Kapitelname („packen“, „README“) oder null @param {string} datei */
export function kapitelVon(datei) {
  return /^docs\/handbuch\/([^/]+)\.md$/.exec(normal(datei))?.[1] ?? null
}

/** Motivname eines Handbuch-Bildes oder null @param {string} datei */
export function motivVon(datei) {
  return /^docs\/bilder\/([^/]+)\.webp$/.exec(normal(datei))?.[1] ?? null
}

/** Betroffene Bereiche; `unklar`, wenn eine Oberflächen-Datei keinem zugeordnet ist. @param {string[]} dateien */
export function bereicheVon(dateien) {
  const treffer = new Set()
  let unklar = false
  for (const datei of dateien.filter(istOberflaeche)) {
    const bereich = BEREICHE.find((b) => b.pfade.test(normal(datei)))
    if (bereich) treffer.add(bereich)
    else unklar = true
  }
  return { bereiche: BEREICHE.filter((b) => treffer.has(b)), unklar }
}

/**
 * Begründung aus der PR-Beschreibung: eine eigene Zeile „Handbuch: nicht nötig – <Grund>“.
 * Ohne Grund zählt sie nicht. HTML-Kommentare (Vorlagen) werden ignoriert.
 * @param {string | null | undefined} text
 */
export function begruendung(text) {
  const sichtbar = (text ?? '').replace(/<!--[\s\S]*?-->/g, '')
  const m = /^[ \t>*_-]*Handbuch:[ \t*_]*nicht nötig[ \t]*[–—:,-]+[ \t]*(\S.*)$/im.exec(sichtbar)
  const grund = m?.[1].replace(/[*_\s]+$/, '')
  return grund && /\p{L}{3}/u.test(grund) ? grund : null
}

/**
 * Bewertet einen einzelnen PR.
 * @param {{ dateien: string[], beschreibung?: string | null }} pr
 * @returns {{ status: 'keine-oberflaeche' | 'handbuch-geaendert' | 'begruendet' | 'fehlt', grund: string | null, bereiche: typeof BEREICHE, unklar: boolean }}
 */
export function bewertePr({ dateien, beschreibung }) {
  const { bereiche, unklar } = bereicheVon(dateien)
  const grund = begruendung(beschreibung)
  const ergebnis = { grund, bereiche, unklar }
  if (!bereiche.length && !unklar) return { ...ergebnis, status: 'keine-oberflaeche' }
  if (dateien.some(kapitelVon)) return { ...ergebnis, status: 'handbuch-geaendert' }
  return { ...ergebnis, status: grund ? 'begruendet' : 'fehlt' }
}

/**
 * Vergleicht alle Änderungen seit dem letzten Release mit dem Handbuch.
 * @param {{ titel: string, dateien: string[], beschreibung?: string | null }[]} aenderungen älteste zuerst
 * @param {string[]} motive alle Motivnamen
 */
export function abgleichSeitRelease(aenderungen, motive) {
  const offen = []
  const spaeter = []
  const begruendet = []
  /** Bereich → Nummer der letzten Änderung */
  const zuletzt = new Map()

  aenderungen.forEach((a, i) => {
    const b = bewertePr(a)
    for (const bereich of b.bereiche) zuletzt.set(bereich, i)
    if (b.status === 'begruendet') begruendet.push({ ...a, ...b })
    if (b.status !== 'fehlt') return
    // Nachgezogen? Nur, wenn danach jedes betroffene Kapitel angefasst wurde (ob es inhaltlich passt, bleibt zu lesen)
    const danach = new Set(aenderungen.slice(i + 1).flatMap((x) => x.dateien.map(kapitelVon).filter(Boolean)))
    const kapitel = [...new Set(b.bereiche.flatMap((x) => x.kapitel))]
    const nachgezogen = !b.unklar && kapitel.every((k) => danach.has(k))
    ;(nachgezogen ? spaeter : offen).push({ ...a, ...b })
  })

  const bilder = motive.filter((motiv) => {
    const letzte = Math.max(
      -1,
      ...[...zuletzt].filter(([b]) => b.motive.some((m) => motiv.startsWith(m))).map(([, i]) => i)
    )
    return letzte >= 0 && !aenderungen.slice(letzte).some((a) => a.dateien.some((d) => motivVon(d) === motiv))
  })

  return { offen, spaeter, begruendet, bilder }
}

/** „Heute, Packliste“ bzw. „Bereich unklar“ @param {{ bereiche: typeof BEREICHE, unklar: boolean }} b */
export function bereichText({ bereiche, unklar }) {
  return [...bereiche.map((b) => b.name), ...(unklar ? [OHNE_BEREICH] : [])].join(', ')
}

/** Zu prüfende Kapitel als Dateipfade @param {{ bereiche: typeof BEREICHE }} b */
export function kapitelDateien({ bereiche }) {
  return [...new Set(bereiche.flatMap((b) => b.kapitel))].map((k) => `docs/handbuch/${k}.md`)
}
