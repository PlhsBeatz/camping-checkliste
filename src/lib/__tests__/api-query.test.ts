import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/offline-sync', () => ({ fetchAndCache: vi.fn() }))

import { ApiQueryError, fetchApiData } from '@/lib/api-query'

function antwort(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))
}

afterEach(() => vi.unstubAllGlobals())

describe('fetchApiData', () => {
  it('liefert data bei Erfolg', async () => {
    antwort(200, { success: true, data: [1, 2] })
    expect(await fetchApiData('/api/x')).toEqual([1, 2])
  })

  it('reicht code, Rückfalltext und Feldhinweise durch', async () => {
    antwort(400, {
      success: false,
      code: 'validation',
      error: 'Ungültige Eingabe – titel: Pflichtfeld',
      fields: [{ path: 'titel', message: 'Pflichtfeld' }],
    })
    const err = (await fetchApiData('/api/x').catch((e: unknown) => e)) as ApiQueryError
    expect(err).toBeInstanceOf(ApiQueryError)
    expect(err).toMatchObject({
      status: 400,
      code: 'validation',
      message: 'Ungültige Eingabe – titel: Pflichtfeld',
      fields: [{ path: 'titel', message: 'Pflichtfeld' }],
    })
  })

  it('ignoriert unbekannte Codes (ältere/fremde Server)', async () => {
    antwort(404, { success: false, code: 'gibts_nicht', error: 'Weg' })
    const err = (await fetchApiData('/api/x').catch((e: unknown) => e)) as ApiQueryError
    expect(err.code).toBeUndefined()
    expect(err.message).toBe('Weg')
  })
})
