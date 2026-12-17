import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ANON_OFFLINE_DB_NAME,
  LEGACY_OFFLINE_DB_NAME,
  clearServiceWorkerRuntimeCaches,
  offlineDbName,
  planOfflineAktivierung,
} from '@/lib/offline-db'

describe('Offline-DB je Nutzer (#351)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('Datenbankname je Nutzer und optional je Mandant', () => {
    expect(offlineDbName('u1')).toBe('camping-u1')
    expect(offlineDbName('u1', null)).toBe('camping-u1')
    expect(offlineDbName('u1', 'm7')).toBe('camping-u1-m7')
    expect(offlineDbName('u1')).not.toBe(offlineDbName('u2'))
  })

  it('Nutzer-DBs kollidieren nicht mit Alt- und Anonym-DB', () => {
    expect(offlineDbName('x')).not.toBe(ANON_OFFLINE_DB_NAME)
    expect(offlineDbName('x')).not.toBe(LEGACY_OFFLINE_DB_NAME)
  })

  it('leert nur Laufzeit-Caches, Precache bleibt', async () => {
    const deleted: string[] = []
    vi.stubGlobal('caches', {
      keys: async () => ['serwist-precache-v2-https://x', 'api-cache', 'images', 'serwist-precache-temp'],
      delete: async (key: string) => {
        deleted.push(key)
        return true
      },
    })
    await clearServiceWorkerRuntimeCaches()
    expect(deleted.sort()).toEqual(['api-cache', 'images'])
  })

  it('ohne Cache-API kein Fehler', async () => {
    await expect(clearServiceWorkerRuntimeCaches()).resolves.toBeUndefined()
  })
})

describe('Offline-DB je Team (#405)', () => {
  const b = (userId: string, mandantId: string | null) => ({ userId, mandantId })

  it('erster Nutzer, gleicher Stand, Nutzerwechsel', () => {
    expect(planOfflineAktivierung(null, b('u1', 'm1'))).toBe('erstmals')
    expect(planOfflineAktivierung(b('u1', 'm1'), b('u1', 'm1'))).toBe('unveraendert')
    expect(planOfflineAktivierung(b('u1', 'm1'), b('u2', 'm1'))).toBe('nutzerwechsel')
  })

  it('Gerät aus der Zeit vor 2.0.0: Nutzer-DB samt Outbox ins Team übernehmen statt löschen', () => {
    expect(planOfflineAktivierung(b('u1', null), b('u1', 'm1'))).toBe('uebernehmen')
  })

  it('Teamwechsel löscht die Daten des alten Teams; Server ohne Team-Angabe ändert nichts', () => {
    expect(planOfflineAktivierung(b('u1', 'm1'), b('u1', 'm2'))).toBe('teamwechsel')
    expect(planOfflineAktivierung(b('u1', 'm1'), b('u1', null))).toBe('unveraendert')
  })
})
