import { describe, expect, it, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'
import { apiNutzungMonat, recordApiNutzung, usdZuMikro } from '@/lib/db/api-nutzung'

describe('API-Nutzung (#352)', () => {
  it('Monat als YYYY-MM in UTC', () => {
    expect(apiNutzungMonat(new Date('2026-12-31T23:30:00Z'))).toBe('2026-12')
    expect(apiNutzungMonat(new Date('2027-01-01T00:00:00Z'))).toBe('2027-01')
  })

  it('USD in Millionstel, ungültige Werte als 0', () => {
    expect(usdZuMikro(0.000123)).toBe(123)
    expect(usdZuMikro(1.5)).toBe(1_500_000)
    expect(usdZuMikro(undefined)).toBe(0)
    expect(usdZuMikro(-1)).toBe(0)
    expect(usdZuMikro(Number.NaN)).toBe(0)
    expect(usdZuMikro('0.1')).toBe(0)
  })

  it('ein UPSERT je Aufruf mit bereinigten Zahlen', async () => {
    const bind = vi.fn().mockReturnValue({ run: vi.fn().mockResolvedValue({}) })
    const prepare = vi.fn().mockReturnValue({ bind })
    const db = { prepare } as unknown as D1Database

    await recordApiNutzung(
      db,
      { anbieter: 'openrouter', modul: 'platzplan', tokensEin: 120.4, tokensAus: -3, kostenMikroUsd: 57 },
      '2026-12'
    )

    expect(prepare).toHaveBeenCalledTimes(1)
    expect(prepare.mock.calls[0]?.[0]).toContain('ON CONFLICT (COALESCE(mandant_id')
    expect(bind).toHaveBeenCalledWith(null, 'openrouter', 'platzplan', '2026-12', 1, 120, 0, 57)
  })
})
