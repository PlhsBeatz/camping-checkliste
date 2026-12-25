import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STARTSEITE_SKRIPT, leseStartseite, zielNachAnmeldung } from '@/lib/startseite'

function speicher(daten: Record<string, string> = {}) {
  return {
    getItem: (key: string) => daten[key] ?? null,
    setItem: (key: string, wert: string) => void (daten[key] = wert),
  }
}

/** Skript wie beim Laden eines Dokuments ausführen; liefert das Ziel der Weiterleitung. */
function laden(url: string, { wahl, sitzung = speicher(), referrer = '' }: {
  wahl?: string
  sitzung?: ReturnType<typeof speicher>
  referrer?: string
}): string | null {
  const { origin, pathname, search } = new URL(url, 'https://app.test')
  let ziel: string | null = null
  const location = { origin, pathname, search, replace: (z: string) => void (ziel = z) }
  const document = { referrer, documentElement: { style: {} } }
  new Function('location', 'sessionStorage', 'localStorage', 'document', STARTSEITE_SKRIPT)(
    location,
    sitzung,
    speicher(wahl ? { 'campcheck.startseite': wahl } : {}),
    document
  )
  return ziel
}

describe('Startseite beim App-Start (#525)', () => {
  it('öffnet die gewählte Seite, sonst Heute', () => {
    expect(laden('/', { wahl: 'packliste' })).toBe('/packliste')
    expect(laden('/', { wahl: 'urlaube' })).toBe('/urlaube')
    expect(laden('/', { wahl: 'heute' })).toBeNull()
    expect(laden('/', {})).toBeNull()
    expect(laden('/', { wahl: 'https://boese.test' })).toBeNull()
  })

  it('leitet nur einmal je Sitzung weiter', () => {
    const sitzung = speicher()
    expect(laden('/', { wahl: 'packliste', sitzung })).toBe('/packliste')
    expect(laden('/', { wahl: 'packliste', sitzung })).toBeNull()
  })

  it('lässt direkte Links und Aufrufe aus der App in Ruhe', () => {
    const sitzung = speicher()
    expect(laden('/urlaube/1', { wahl: 'packliste', sitzung })).toBeNull()
    expect(laden('/', { wahl: 'packliste', sitzung })).toBeNull()
    expect(laden('/?vacation=1', { wahl: 'urlaube' })).toBeNull()
    expect(laden('/', { wahl: 'urlaube', referrer: 'https://app.test/tools' })).toBeNull()
  })
})

describe('Ziel nach der Anmeldung', () => {
  beforeEach(() => vi.stubGlobal('localStorage', speicher({ 'campcheck.startseite': 'urlaube' })))
  afterEach(() => vi.unstubAllGlobals())

  it('ist die Startseite, außer eine bestimmte Seite wurde aufgerufen', () => {
    expect(zielNachAnmeldung('/')).toBe('/urlaube')
    expect(zielNachAnmeldung('/ausruestung')).toBe('/ausruestung')
    expect(zielNachAnmeldung('/?vacation=1')).toBe('/?vacation=1')
  })

  it('fällt bei unbekanntem Wert auf Heute zurück', () => {
    vi.stubGlobal('localStorage', speicher({ 'campcheck.startseite': 'toString' }))
    expect(leseStartseite()).toBe('heute')
  })
})
