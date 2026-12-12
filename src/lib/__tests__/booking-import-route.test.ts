import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * #418: Offene Buchungsimporte enthalten Mailinhalte (Namen, Adressen, Preise).
 * GET und POST nur mit der Fähigkeit `canManageBookingImports` – Mitglieder erhalten 403,
 * ohne dass die Datenbank gelesen wird.
 */
const mocks = vi.hoisted(() => ({
  role: 'standard' as string,
  count: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
}))

vi.mock('@/lib/api-auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-auth')>()
  return {
    ...actual,
    requireAuth: vi.fn(async () => ({
      session: { id: 'u1' },
      userContext: { userId: 'u1', role: mocks.role, mitreisenderId: null, permissions: [] },
    })),
  }
})
vi.mock('@/lib/db/client', () => ({
  getDB: vi.fn(async () => ({})),
  getCampingPhotosR2: vi.fn(async () => null),
}))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/booking-db', () => ({
  countPendingBookingImports: mocks.count,
  listPendingBookingImports: mocks.list,
  getBookingImportPending: mocks.get,
  confirmBookingImport: vi.fn(),
  createBookingImportPending: vi.fn(),
  dismissBookingImport: vi.fn(),
}))

import { GET, POST } from '@/app/api/booking-import/route'

const ctx = { params: Promise.resolve({}) }

function get(query = '') {
  return GET(new NextRequest(`https://x.test/api/booking-import${query}`), ctx)
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.count.mockResolvedValue(2)
  mocks.list.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }])
  mocks.get.mockResolvedValue(null)
})

describe('/api/booking-import – Berechtigung (#418)', () => {
  it.each(['', '?count=1', '?id=p1'])('GET%s als Mitglied → 403 ohne DB-Zugriff', async (query) => {
    mocks.role = 'standard'
    const res = await get(query)
    expect(res.status).toBe(403)
    const json = (await res.json()) as { success: boolean; code: string }
    expect(json).toMatchObject({ success: false, code: 'forbidden' })
    expect(mocks.count).not.toHaveBeenCalled()
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.get).not.toHaveBeenCalled()
  })

  it('POST als Mitglied → 403', async () => {
    mocks.role = 'standard'
    const res = await POST(
      new NextRequest('https://x.test/api/booking-import', {
        method: 'POST',
        body: JSON.stringify({ action: 'dismiss', pending_id: 'p1' }),
      }),
      ctx
    )
    expect(res.status).toBe(403)
  })

  it.each(['admin', 'system_admin'])('GET als %s liefert die Liste', async (role) => {
    mocks.role = role
    const res = await get()
    expect(res.status).toBe(200)
    const json = (await res.json()) as { data: { count: number; list: unknown[] } }
    expect(json.data.count).toBe(2)
    expect(json.data.list).toHaveLength(2)
  })
})
