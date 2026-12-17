import { describe, expect, it, vi } from 'vitest'
import {
  clearIntegrationDebounce,
  notifyPackingSyncChange,
  packingSyncDoName,
  scheduleIntegrationDebounce,
} from '@/lib/packing-sync'

/** Durable Object je Team und Urlaub (#407) */
function fakeNamespace() {
  const anfragen: { name: string; pfad: string; body: string | null }[] = []
  const ns = {
    idFromName: vi.fn((name: string) => ({ name })),
    get: vi.fn((id: { name: string }) => ({
      fetch: vi.fn(async (req: Request) => {
        anfragen.push({ name: id.name, pfad: new URL(req.url).pathname, body: req.method === 'POST' ? await req.text() : null })
        return new Response('{"ok":true}')
      }),
    })),
  }
  return { env: { PACKING_SYNC_DO: ns as unknown as DurableObjectNamespace }, ns, anfragen }
}

describe('packingSyncDoName', () => {
  it('trennt gleiche Urlaubs-IDs verschiedener Teams', () => {
    expect(packingSyncDoName('team-a', 'u1')).toBe('team-a:u1')
    expect(packingSyncDoName('team-a', 'u1')).not.toBe(packingSyncDoName('team-b', 'u1'))
    expect(() => packingSyncDoName('', 'u1')).toThrow()
  })
})

describe('DO-Aufrufe', () => {
  it('adressieren Benachrichtigung, Debounce und Verwerfen über Team und Urlaub', async () => {
    const { env, anfragen } = fakeNamespace()
    await notifyPackingSyncChange(env, 'team-a', 'u1')
    expect(await scheduleIntegrationDebounce(env, 'team-a', 'u1', 2)).toBe(true)
    await clearIntegrationDebounce(env, 'team-a', 'u1')
    expect(anfragen.map((a) => a.name)).toEqual(['team-a:u1', 'team-a:u1', 'team-a:u1'])
    const geplant = anfragen.find((a) => a.pfad === '/internal/schedule-integration')
    expect(JSON.parse(geplant?.body ?? '{}')).toEqual({ mandantId: 'team-a', vacationId: 'u1', packedDelta: 2 })
  })

  it('ohne Binding: nichts geplant, kein Fehler', async () => {
    expect(await scheduleIntegrationDebounce({}, 'team-a', 'u1', 1)).toBe(false)
    await expect(notifyPackingSyncChange({}, 'team-a', 'u1')).resolves.toBeUndefined()
  })
})
