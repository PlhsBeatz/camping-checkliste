import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }))
vi.mock('@/lib/logger', () => ({ logger: { warn } }))
vi.mock('@/lib/fremd-api-zugang', () => ({ pruefeFremdApi: vi.fn(async () => undefined) }))
vi.mock('@/lib/db/api-nutzung', () => ({ trackApiNutzung: vi.fn() }))

import { googleFetch } from '@/lib/google-api-fetch'

/** Abgelehnte Google-Aufrufe sind im Log erkennbar, ohne den Schlüssel zu verraten (#472) */
const URL_MIT_SCHLUESSEL = 'https://places.googleapis.com/v1/places/x/photos/y/media?key=AIzaGeheim-123'

beforeEach(() => warn.mockClear())
afterEach(() => vi.unstubAllGlobals())

describe('googleFetch', () => {
  it('loggt Status und Grund einer Ablehnung, nie den Schlüssel; Antwort bleibt lesbar', async () => {
    const body = {
      error: {
        status: 'PERMISSION_DENIED',
        message: 'Key AIzaGeheim-123 denied',
        details: [{ '@type': 'x' }, { reason: 'ACCESS_DENIED' }],
      },
    }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status: 403 })))
    const res = await googleFetch('places_photo', 'team', URL_MIT_SCHLUESSEL)
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]?.[2]).toMatchObject({ sku: 'places_photo', status: 403, grund: 'ACCESS_DENIED' })
    expect(JSON.stringify(warn.mock.calls)).not.toContain('AIza')
    expect(await res.json()).toEqual(body)
  })

  it('kommt mit Antworten ohne JSON zurecht und loggt Erfolge nicht', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('kaputt', { status: 502 })))
    expect((await googleFetch('places_photo', 'team', URL_MIT_SCHLUESSEL)).status).toBe(502)
    expect(warn).toHaveBeenCalledOnce()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok')))
    await googleFetch('places_photo', 'team', URL_MIT_SCHLUESSEL)
    expect(warn).toHaveBeenCalledOnce()
  })
})
