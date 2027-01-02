import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toast = vi.hoisted(() => ({ warning: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const verbindung = (onLine: boolean) => vi.stubGlobal('navigator', { onLine })

describe('offline-toast', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('schweigt offline zum Cache – das sagt schon das Banner', async () => {
    verbindung(false)
    const { showCacheToast } = await import('@/lib/offline-toast')
    showCacheToast('aus dem Cache')
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('meldet den Cache bei gestörtem Server nur alle fünf Minuten', async () => {
    verbindung(true)
    const { showCacheToast } = await import('@/lib/offline-toast')
    showCacheToast('aus dem Cache')
    showCacheToast('aus dem Cache')
    expect(toast.warning).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5 * 60_000)
    showCacheToast('aus dem Cache')
    expect(toast.warning).toHaveBeenCalledTimes(2)
  })

  it('bestätigt offline wie online mit der grünen Meldung, ergänzt um den Versand', async () => {
    verbindung(false)
    const { meldeOffline } = await import('@/lib/offline-toast')
    const { leseErfolg } = await import('@/lib/meldung')
    meldeOffline()
    expect(leseErfolg()).toMatchObject({ text: 'Gespeichert', symbol: 'wolke' })
    meldeOffline('Optimierung gelöscht')
    expect(leseErfolg()).toMatchObject({
      text: 'Optimierung gelöscht',
      detail: 'Wird gesendet, sobald du wieder Netz hast',
    })
  })
})
