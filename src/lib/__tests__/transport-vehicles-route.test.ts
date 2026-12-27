import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * POST /api/transport-vehicles ohne Haushalt: klare 400 statt Fremdschlüssel-500.
 * DB-Zugriffe sind gemockt – geprüft wird nur die Validierung der Route.
 */
const mocks = vi.hoisted(() => ({
  hasAnyGruppe: vi.fn(),
  gruppeExists: vi.fn(),
  create: vi.fn(),
}))

vi.mock('@/lib/api-auth', () => ({
  requireAuth: vi.fn(async () => ({
    session: { id: 'u1' },
    userContext: {
      userId: 'u1',
      role: 'admin',
      mitreisenderId: null,
      mandantId: 'mandant_bestand',
      mandant: { id: 'mandant_bestand' },
    },
  })),
  requireAdmin: () => null,
}))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => ({})) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@/lib/db/mitreisende', () => ({
  hasAnyMitreisendenGruppe: mocks.hasAnyGruppe,
  mitreisendenGruppeExists: mocks.gruppeExists,
}))
vi.mock('@/lib/db/transport', () => ({
  createTransportVehicle: mocks.create,
  getTransportVehiclesWithFestgewicht: vi.fn(),
  updateTransportVehicle: vi.fn(),
  deleteTransportVehicle: vi.fn(),
  replaceTransportVehicle: vi.fn(),
  isTransportVehicleInUse: vi.fn(),
  inactivateTransportVehicle: vi.fn(),
  transportVerweiseImTeam: vi.fn(async () => true),
  transportNameVergeben: vi.fn(async () => false),
}))

import { POST } from '@/app/api/transport-vehicles/route'

function post(body: Record<string, unknown>) {
  return POST(
    new NextRequest('https://x.test/api/transport-vehicles', {
      method: 'POST',
      body: JSON.stringify({ name: 'Wohnwagen', eigengewicht: 1200, zulGesamtgewicht: 1500, ...body }),
    }),
    { params: Promise.resolve({}) }
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.create.mockResolvedValue('tv-1')
})

describe('POST /api/transport-vehicles – Haushalt', () => {
  it('lehnt ohne Haushalt und ohne vorhandene Haushalte mit 400 ab', async () => {
    mocks.hasAnyGruppe.mockResolvedValue(false)
    const res = await post({})
    expect(res.status).toBe(400)
    const json = (await res.json()) as { error: string }
    expect(json.error).toMatch(/Haushalt anlegen/)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('legt ohne Angabe an, wenn es einen Standard-Haushalt gibt', async () => {
    mocks.hasAnyGruppe.mockResolvedValue(true)
    const res = await post({})
    expect(res.status).toBe(200)
    expect(mocks.create).toHaveBeenCalledOnce()
  })

  it('prüft einen angegebenen Haushalt ohne Zusatzabfrage', async () => {
    mocks.gruppeExists.mockResolvedValue(true)
    const res = await post({ gruppeId: 'grp-1' })
    expect(res.status).toBe(200)
    expect(mocks.hasAnyGruppe).not.toHaveBeenCalled()
  })

  it('meldet einen unbekannten Haushalt mit 400', async () => {
    mocks.gruppeExists.mockResolvedValue(false)
    const res = await post({ gruppeId: 'grp-weg' })
    expect(res.status).toBe(400)
    expect(mocks.create).not.toHaveBeenCalled()
  })
})
