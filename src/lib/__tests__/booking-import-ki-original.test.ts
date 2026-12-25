import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/** #201: KI-Analyse mit fehlendem Text (Auswertung beim Empfang abgebrochen) und mit sehr großem Original */
const mocks = vi.hoisted(() => ({ ki: vi.fn(), arrayBuffer: vi.fn(), size: 100, inhalt: null as string | null }))

vi.mock('@/lib/api-auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-auth')>()),
  requireAuth: vi.fn(async () => ({
    session: { id: 'u1' },
    userContext: {
      userId: 'u1', role: 'owner', mitreisenderId: null, permissions: [], mandantId: 't',
      mandant: { id: 't', module: ['buchungsimport'] },
    },
  })),
}))
process.env.OPENROUTER_API_KEY = 'test-schluessel'
vi.mock('@/lib/db/client', () => ({
  getDB: vi.fn(async () => ({})),
  getTeamR2: vi.fn(async () => ({ get: async () => ({ size: mocks.size, arrayBuffer: mocks.arrayBuffer }) })),
}))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/booking-db', () => ({
  getBookingImportPending: vi.fn(async () => ({
    id: 'p1', betreff: 'Buchung', absender: null, inhalt_text: mocks.inhalt, r2_object_key: 'm/t/booking-eml/p1.eml',
  })),
}))
vi.mock('@/lib/booking-ai-analyze', () => ({ analyzeBookingWithOpenRouter: mocks.ki, buildBookingAiStayContext: vi.fn(async () => []) }))
vi.mock('@/lib/booking-stay-matcher', () => ({ suggestStayMatch: vi.fn(async () => null) }))
vi.mock('@/lib/db/vacations', () => ({ getVacations: vi.fn(async () => []) }))

import { POST } from '@/app/api/booking-import/route'

const analysiere = async () => {
  const res = await POST(
    new NextRequest('https://x.test/api/booking-import', { method: 'POST', body: JSON.stringify({ action: 'analyze-ai', pending_id: 'p1' }) }),
    { params: Promise.resolve({}) }
  )
  expect(res.status, await res.clone().text()).toBe(200)
  return (await res.json()) as { data: { ai_meta: { pdfs_skipped: { filename: string }[] } } }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.ki.mockResolvedValue({})
  mocks.arrayBuffer.mockResolvedValue(
    new TextEncoder().encode('Subject: Buchung\r\nContent-Type: text/plain\r\n\r\nPlatznummer 42').buffer
  )
  Object.assign(mocks, { size: 100, inhalt: null })
})

describe('KI-Analyse aus dem Original', () => {
  it('holt fehlenden Text aus dem Original', async () => {
    await analysiere()
    expect(mocks.ki.mock.calls[0]![2].emailText).toContain('Platznummer 42')
  })

  it('zerlegt ein sehr großes Original nicht', async () => {
    Object.assign(mocks, { size: 6 * 1024 * 1024, inhalt: 'Gespeicherter Text' })
    const json = await analysiere()
    expect(mocks.arrayBuffer).not.toHaveBeenCalled()
    expect(mocks.ki.mock.calls[0]![2].emailText).toBe('Gespeicherter Text')
    expect(json.data.ai_meta.pdfs_skipped).toHaveLength(1)
  })
})
