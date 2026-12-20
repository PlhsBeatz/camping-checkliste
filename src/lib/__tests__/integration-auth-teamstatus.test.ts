import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Token-Zugriffe respektieren Teamstatus und Module (Sicherheitsreview #417) */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))

import { requireIntegrationAuth } from '@/lib/integration-auth'
import { createIntegrationToken, ensureCalendarIntegrationToken } from '@/lib/integration-db'

let raw: DatabaseSync

beforeEach(() => {
  raw = schemaDb()
  state.db = asD1(raw)
})

const anfrage = (token: string) =>
  new NextRequest('https://x.test/api/integrations/wartung-status', { headers: { authorization: `Bearer ${token}` } })

async function status(token: string, opts?: Parameters<typeof requireIntegrationAuth>[1]) {
  const r = await requireIntegrationAuth(anfrage(token), opts)
  if (!(r instanceof NextResponse)) return { ok: true as const, mandantId: r.mandantId }
  return { ok: false as const, status: r.status, code: ((await r.json()) as { code: string }).code }
}

describe('requireIntegrationAuth', () => {
  it('aktives Team mit eingeschaltetem Modul: Zugriff mit dem Team des Tokens', async () => {
    const t = await createIntegrationToken(asD1(raw), A, 'HA')
    expect(await status(t!.token)).toEqual({ ok: true, mandantId: A })
    expect(await status(t!.token, { modul: 'wartung' })).toEqual({ ok: true, mandantId: A })
  })

  it('gesperrtes oder zur Löschung vorgemerktes Team: 403 tenant_locked', async () => {
    const t = await createIntegrationToken(asD1(raw), A, 'HA')
    for (const s of ['gesperrt', 'loeschung_angefordert']) {
      raw.exec(`UPDATE mandanten SET status = '${s}' WHERE id = '${A}'`)
      expect(await status(t!.token)).toEqual({ ok: false, status: 403, code: 'tenant_locked' })
    }
  })

  it('Kalender-Token eines gesperrten Teams liefert ebenfalls nichts', async () => {
    const kal = await ensureCalendarIntegrationToken(asD1(raw), A)
    raw.exec(`UPDATE mandanten SET status = 'gesperrt' WHERE id = '${A}'`)
    expect(await status(kal!.token, { purpose: 'calendar' })).toEqual({ ok: false, status: 403, code: 'tenant_locked' })
  })

  it('Modul aus oder vom Betreiber gesperrt: 403 module_disabled, ohne Modul-Angabe weiter erlaubt', async () => {
    const t = await createIntegrationToken(asD1(raw), A, 'HA')
    raw.exec(`UPDATE mandant_module SET aktiv = 0 WHERE mandant_id = '${A}' AND modul = 'wartung'`)
    expect(await status(t!.token, { modul: 'wartung' })).toEqual({ ok: false, status: 403, code: 'module_disabled' })
    raw.exec(`UPDATE mandant_module SET aktiv = 1, gesperrt = 1 WHERE mandant_id = '${A}' AND modul = 'wartung'`)
    expect(await status(t!.token, { modul: 'wartung' })).toEqual({ ok: false, status: 403, code: 'module_disabled' })
    expect(await status(t!.token, { modul: 'buchungsimport' })).toEqual({ ok: true, mandantId: A })
    expect(await status(t!.token)).toEqual({ ok: true, mandantId: A })
  })
})
