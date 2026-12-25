import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { schreibeGeraeteSchalter } from '@/lib/geraete-schalter'
import { getInitialPacklistUiState, writePacklistUiSettings } from '@/lib/packlist-ui-settings'

function speicher() {
  const daten = new Map<string, string>()
  return {
    getItem: (key: string) => daten.get(key) ?? null,
    setItem: (key: string, wert: string) => void daten.set(key, wert),
  }
}

describe('Gepacktes ausblenden: Sitzung vor Standard des Geräts (#524)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('localStorage', speicher())
    vi.stubGlobal('sessionStorage', speicher())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('blendet ohne Einstellung aus', () => {
    expect(getInitialPacklistUiState('u-ohne').hidePackedItems).toBe(true)
  })

  it('nutzt den Standard des Geräts, wenn der Urlaub keine eigene Auswahl hat', () => {
    schreibeGeraeteSchalter('gepacktesAusblenden', false)
    expect(getInitialPacklistUiState('u-standard').hidePackedItems).toBe(false)
    // Eine andere gespeicherte Ansicht zählt nicht als Auswahl
    writePacklistUiSettings('u-standard', { listDisplayMode: 'alles' })
    expect(getInitialPacklistUiState('u-standard').hidePackedItems).toBe(false)
  })

  it('zieht die Auswahl der Sitzung vor, nur für diesen Urlaub', () => {
    schreibeGeraeteSchalter('gepacktesAusblenden', false)
    writePacklistUiSettings('u-eigen', { hidePackedItems: true })
    expect(getInitialPacklistUiState('u-eigen').hidePackedItems).toBe(true)
    expect(getInitialPacklistUiState('u-anderer').hidePackedItems).toBe(false)
  })
})
