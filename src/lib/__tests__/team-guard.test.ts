import { describe, expect, it, vi } from 'vitest'
import { createTeamGuardFetch, istTeamGewechselt } from '@/lib/team-guard'
import { TEAM_HEADER } from '@/lib/team-header'

/** Clientseitiger Team-Schutz (#405) */
const ORIGIN = 'https://app.test'

function setup(opts: { team?: string | null; antwort?: () => Response } = {}) {
  const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    opts.antwort ? opts.antwort() : Response.json({ success: true })
  )
  const beiWechsel = vi.fn()
  const guarded = createTeamGuardFetch({
    team: () => (opts.team === undefined ? 'team-a' : opts.team),
    beiWechsel,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    origin: ORIGIN,
  })
  const gesendetesTeam = (i = 0) => new Headers(fetchImpl.mock.calls[i]?.[1]?.headers).get(TEAM_HEADER)
  return { guarded, fetchImpl, beiWechsel, gesendetesTeam }
}

const teamGewechselt = () => Response.json({ success: false, code: 'team_gewechselt', error: 'x' }, { status: 409 })

describe('createTeamGuardFetch', () => {
  it('hängt das Team der Offline-Daten an API-Aufrufe und behält vorhandene Header', async () => {
    const { guarded, fetchImpl, gesendetesTeam } = setup()
    await guarded('/api/packing-items', { method: 'PUT', headers: { 'Content-Type': 'application/json' } })
    expect(gesendetesTeam()).toBe('team-a')
    expect(new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).get('content-type')).toBe('application/json')
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
  })

  it('auch für absolute URLs und Request-Objekte der eigenen Origin', async () => {
    const { guarded, fetchImpl, gesendetesTeam } = setup()
    await guarded(new URL(`${ORIGIN}/api/vacations`))
    await guarded(new Request(`${ORIGIN}/api/vacations`, { headers: { 'x-andere': '1' } }))
    expect(gesendetesTeam(0)).toBe('team-a')
    expect(gesendetesTeam(1)).toBe('team-a')
    expect(new Headers(fetchImpl.mock.calls[1]?.[1]?.headers).get('x-andere')).toBe('1')
  })

  it('nicht für /api/auth/* (Team bestimmen bzw. wechseln), fremde Origins, Nicht-API-Pfade oder ohne Team', async () => {
    const mitTeam = setup()
    await mitTeam.guarded('/api/auth/me')
    await mitTeam.guarded('/api/auth/team-wechseln', { method: 'POST' })
    await mitTeam.guarded('https://fremd.test/api/vacations')
    await mitTeam.guarded('/_next/static/x.js')
    for (let i = 0; i < 4; i++) expect(mitTeam.gesendetesTeam(i)).toBeNull()

    const ohneTeam = setup({ team: null })
    await ohneTeam.guarded('/api/vacations')
    expect(ohneTeam.gesendetesTeam()).toBeNull()
  })

  it('409 team_gewechselt → neu laden; die Antwort bleibt für den Aufrufer lesbar', async () => {
    const { guarded, beiWechsel } = setup({ antwort: teamGewechselt })
    const res = await guarded('/api/packing-items', { method: 'POST' })
    expect(beiWechsel).toHaveBeenCalledOnce()
    expect(((await res.json()) as { code: string }).code).toBe('team_gewechselt')
  })

  it('anderer 409 (Konflikt) löst kein Neuladen aus', async () => {
    const { guarded, beiWechsel } = setup({
      antwort: () => Response.json({ success: false, code: 'conflict' }, { status: 409 }),
    })
    await guarded('/api/packing-items')
    expect(beiWechsel).not.toHaveBeenCalled()
  })
})

describe('istTeamGewechselt', () => {
  it('erkennt nur 409 mit Code team_gewechselt', async () => {
    expect(await istTeamGewechselt(teamGewechselt())).toBe(true)
    expect(await istTeamGewechselt(Response.json({ code: 'team_gewechselt' }, { status: 403 }))).toBe(false)
    expect(await istTeamGewechselt(new Response('kein json', { status: 409 }))).toBe(false)
  })
})
