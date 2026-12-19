import { afterEach, describe, expect, it, vi } from 'vitest'
import Dexie from 'dexie'
import { activateOfflineUser, aktivesOfflineTeam, mitFrist } from '@/lib/offline-db'

/** Einfacher localStorage-Ersatz (Node hat keinen) */
function stubLocalStorage(start: Record<string, string>) {
  const daten = new Map(Object.entries(start))
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => daten.get(k) ?? null,
    setItem: (k: string, v: string) => void daten.set(k, v),
    removeItem: (k: string) => void daten.delete(k),
  })
}

describe('Teamwechsel bei blockierter Offline-Datenbank (#256)', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('mitFrist liefert das Ergebnis oder nach Ablauf den Ersatz', async () => {
    vi.useFakeTimers()
    expect(await mitFrist(Promise.resolve(7), 1000, 0)).toBe(7)
    const haengt = mitFrist(new Promise<number>(() => {}), 1000, 0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await haengt).toBe(0)
  })

  it('schaltet auf das neue Team um, auch wenn ein anderer Tab das Löschen der alten DB blockiert', async () => {
    vi.useFakeTimers()
    stubLocalStorage({ 'campcheck.offline-user': 'u1', 'campcheck.offline-team': 'team-alt' })
    // Android-Chrome: eingefrorener Hintergrund-Tab hält die alte DB offen → Löschen wird nie fertig
    const loeschen = vi.spyOn(Dexie, 'delete').mockImplementation(() => new Promise<void>(() => {}) as never)

    const ergebnis = activateOfflineUser('u1', 'team-neu', { ungesendetVerwerfen: true })
    // Schon vor Ablauf der Frist gilt das neue Team – Anfragen tragen sofort den richtigen Header
    await vi.advanceTimersByTimeAsync(0)
    expect(aktivesOfflineTeam()).toBe('team-neu')
    await vi.advanceTimersByTimeAsync(2_000)

    expect(await ergebnis).toBe('gewechselt')
    expect(loeschen).toHaveBeenCalledWith('camping-u1-team-alt')
  })
})
