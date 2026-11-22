import { describe, expect, it } from 'vitest'
import { isStaleClientWrite, withClientTimestamp } from '@/lib/last-write-wins'

describe('isStaleClientWrite', () => {
  it('ist veraltet, wenn der Server neuer ist', () => {
    expect(isStaleClientWrite('2026-01-01T10:00:00Z', '2026-01-01T10:00:01Z')).toBe(true)
  })

  it('akzeptiert gleiche oder ältere Server-Stände', () => {
    expect(isStaleClientWrite('2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z')).toBe(false)
    expect(isStaleClientWrite('2026-01-01T10:00:00Z', '2025-12-31T10:00:00Z')).toBe(false)
  })

  it('fehlende oder ungültige Zeitstempel → kein Konflikt', () => {
    expect(isStaleClientWrite(undefined, '2026-01-01T10:00:00Z')).toBe(false)
    expect(isStaleClientWrite('2026-01-01T10:00:00Z', null)).toBe(false)
    expect(isStaleClientWrite('kaputt', '2026-01-01T10:00:00Z')).toBe(false)
  })
})

describe('withClientTimestamp', () => {
  it('ergänzt einen ISO-Zeitstempel, ohne das Payload zu verändern', () => {
    const payload = { id: 'a' }
    const out = withClientTimestamp(payload)
    expect(out.id).toBe('a')
    expect(Number.isNaN(Date.parse(out.client_updated_at ?? ''))).toBe(false)
    expect(payload).toEqual({ id: 'a' })
  })
})
