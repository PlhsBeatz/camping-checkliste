import { describe, expect, it, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'
import { apiNutzungMonat, listApiNutzung, recordApiNutzung, usdZuMikro } from '@/lib/db/api-nutzung'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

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
      {
        anbieter: 'openrouter',
        modul: 'platzplan',
        mandantId: 'team-a',
        tokensEin: 120.4,
        tokensAus: -3,
        kostenMikroUsd: 57,
      },
      '2026-12'
    )

    expect(prepare).toHaveBeenCalledTimes(1)
    expect(prepare.mock.calls[0]?.[0]).toContain('ON CONFLICT (COALESCE(mandant_id')
    expect(bind).toHaveBeenCalledWith('team-a', 'openrouter', 'platzplan', '2026-12', 1, 120, 0, 57)
  })
})

describe('API-Nutzung je Team (#403)', () => {
  it('zählt je Team getrennt; ein Team sieht nur seine Nutzung, Aufrufe ohne Team keiner', async () => {
    const db = asD1(schemaDb())
    const monat = apiNutzungMonat()
    await recordApiNutzung(db, { anbieter: 'google', modul: 'directions', mandantId: A }, monat)
    await recordApiNutzung(db, { anbieter: 'google', modul: 'directions', mandantId: A }, monat)
    await recordApiNutzung(db, { anbieter: 'google', modul: 'directions', mandantId: 'team-b' }, monat)
    await recordApiNutzung(db, { anbieter: 'openrouter', modul: 'xor_bestaetigung', mandantId: null, kostenMikroUsd: 9 }, monat)
    await recordApiNutzung(db, { anbieter: 'openrouter', modul: 'xor_bestaetigung', mandantId: null, kostenMikroUsd: 1 }, monat)

    expect(await listApiNutzung(db, A)).toEqual([
      { monat, anbieter: 'google', modul: 'directions', aufrufe: 2, tokens_ein: 0, tokens_aus: 0, kosten_mikro_usd: 0 },
    ])
    expect((await listApiNutzung(db, 'team-b')).map((z) => z.aufrufe)).toEqual([1])
    expect(await listApiNutzung(db, 'team-c')).toEqual([])
  })
})
