/** Ein/Aus-Einstellungen, die wie das Farbschema nur für dieses Gerät gelten. Standard: an. */
const SCHALTER_KEYS = {
  /** Packhinweise am Wetter (#326) */
  wetterPackhinweise: 'campcheck.weatherPackingHints',
  /** Standard für „Gepacktes ausblenden“ in der Packliste (#524) */
  gepacktesAusblenden: 'campcheck.hidePackedDefault',
} as const

export type GeraeteSchalter = keyof typeof SCHALTER_KEYS

const EVENT = 'campcheck:geraete-schalter'

export function leseGeraeteSchalter(name: GeraeteSchalter): boolean {
  try {
    return localStorage.getItem(SCHALTER_KEYS[name]) !== '0'
  } catch {
    // Server oder gesperrter Speicher
    return true
  }
}

export function schreibeGeraeteSchalter(name: GeraeteSchalter, an: boolean): void {
  try {
    localStorage.setItem(SCHALTER_KEYS[name], an ? '1' : '0')
  } catch {
    // ignore
  }
  meldeGeraeteEinstellung()
}

/** Nach dem Speichern aufrufen, damit offene Ansichten nachziehen. */
export function meldeGeraeteEinstellung(): void {
  window.dispatchEvent(new Event(EVENT))
}

/** Meldet Änderungen aus diesem und aus anderen Tabs. */
export function beobachteGeraeteSchalter(cb: () => void): () => void {
  window.addEventListener(EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}
