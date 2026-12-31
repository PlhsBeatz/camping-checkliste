import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toast = vi.hoisted(() => ({ warning: vi.fn(), info: vi.fn() }))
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

  it('ersetzt „Offline gespeichert“, statt Meldungen zu stapeln', async () => {
    verbindung(false)
    const { showQueuedToast } = await import('@/lib/offline-toast')
    showQueuedToast()
    showQueuedToast({ description: 'Gelöscht' })
    expect(toast.info.mock.calls.map(([, o]) => (o as { id: string }).id)).toEqual([
      'offline-gespeichert',
      'offline-gespeichert',
    ])
  })
})
