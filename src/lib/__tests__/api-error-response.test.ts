import { describe, expect, it } from 'vitest'
import { apiErrorResponse } from '@/lib/api-error-response'

describe('apiErrorResponse', () => {
  it('einheitliches Format mit Standardtext je Code', async () => {
    const res = apiErrorResponse(401, 'invalid_credentials')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ success: false, code: 'invalid_credentials', error: 'Ungültige E-Mail oder Passwort' })
  })

  it('eigene Meldung, Feldliste und zusätzliche Header', async () => {
    const res = apiErrorResponse(429, 'too_many_attempts', 'Bitte warten', [{ path: 'email', message: 'x' }], {
      headers: { 'Retry-After': '60' },
    })
    expect(res.headers.get('Retry-After')).toBe('60')
    expect(await res.json()).toEqual({
      success: false,
      code: 'too_many_attempts',
      error: 'Bitte warten',
      fields: [{ path: 'email', message: 'x' }],
    })
  })
})
