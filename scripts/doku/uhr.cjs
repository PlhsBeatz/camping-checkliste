/**
 * Wird dem Dev-Server per NODE_OPTIONS vorgeladen: stellt die Uhr auf den Demo-Zeitpunkt aus
 * `DOKU_UHR_DATEI` (ISO-Zeit, zur Laufzeit änderbar) und sperrt kostenpflichtige Fremddienste.
 */
// Preload per --require, deshalb CommonJS
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { readFileSync } = require('node:fs')

const EchtesDate = Date
let versatz = 0
function stellen() {
  try {
    const ziel = EchtesDate.parse(readFileSync(process.env.DOKU_UHR_DATEI, 'utf8').trim())
    if (Number.isFinite(ziel)) versatz = ziel - EchtesDate.now()
  } catch {
    // Datei fehlt noch – echte Zeit
  }
}
stellen()
setInterval(stellen, 1000).unref()

globalThis.Date = class Date extends EchtesDate {
  constructor(...args) {
    if (args.length === 0) super(EchtesDate.now() + versatz)
    else super(...args)
  }
  static now() {
    return EchtesDate.now() + versatz
  }
  // Next übernimmt beim Umhüllen von Date nur eigene statische Methoden, keine geerbten
  static UTC = EchtesDate.UTC
  static parse = EchtesDate.parse
}

const GESPERRT = /(^|\.)(googleapis\.com|openrouter\.ai|api\.github\.com)$/
const echterFetch = globalThis.fetch
globalThis.fetch = (ziel, init) => {
  const url = new URL(typeof ziel === 'string' || ziel instanceof URL ? ziel : ziel.url)
  if (GESPERRT.test(url.hostname)) return Promise.reject(new Error(`Für Screenshots gesperrt: ${url.hostname}`))
  return echterFetch(ziel, init)
}
