import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  applyIntegrationPackingDelta,
  createIntegrationToken,
  createIntegrationWebhook,
  deleteIntegrationWebhook,
  ensureCalendarIntegrationToken,
  findIntegrationTokenByBearer,
  getEnabledIntegrationWebhooks,
  getIntegrationVacationState,
  listIntegrationTokens,
  listIntegrationWebhooks,
  logWebhookDelivery,
  revokeIntegrationToken,
  rotateCalendarIntegrationToken,
  updateIntegrationWebhook,
  upsertIntegrationVacationState,
} from '@/lib/integration-db'
import { createVacation } from '@/lib/db/vacations'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung von Integrations-Tokens, Kalender-Token, Webhooks und Pack-Zustand (#403) */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B')`)
  db = asD1(raw)
})

describe('Integrations-Tokens je Team', () => {
  it('Team B sieht und widerruft keine Tokens von A; der Token nennt sein Team', async () => {
    const t = await createIntegrationToken(db, A, 'Home Assistant')
    expect(t).not.toBeNull()

    expect(await listIntegrationTokens(db, B)).toEqual([])
    expect(await revokeIntegrationToken(db, B, t!.id)).toBe(false)
    expect((await listIntegrationTokens(db, A)).map((x) => x.id)).toEqual([t!.id])
    expect((await findIntegrationTokenByBearer(db, t!.token))?.mandant_id).toBe(A)

    expect(await revokeIntegrationToken(db, A, t!.id)).toBe(true)
    expect(await findIntegrationTokenByBearer(db, t!.token)).toBeNull()
  })

  it('jedes Team hat einen eigenen Kalender-Token; Erneuern trifft nur das eigene', async () => {
    const a = await ensureCalendarIntegrationToken(db, A)
    const b = await ensureCalendarIntegrationToken(db, B)
    expect(a?.created).toBe(true)
    expect(b?.created).toBe(true)
    expect(a!.token).not.toBe(b!.token)
    expect((await ensureCalendarIntegrationToken(db, A))?.token).toBe(a!.token)

    const b2 = await rotateCalendarIntegrationToken(db, B)
    expect(b2!.token).not.toBe(b!.token)
    expect((await ensureCalendarIntegrationToken(db, A))?.token).toBe(a!.token)
    expect((await findIntegrationTokenByBearer(db, a!.token))?.mandant_id).toBe(A)
    expect(await findIntegrationTokenByBearer(db, b!.token)).toBeNull()
    expect((await findIntegrationTokenByBearer(db, b2!.token))?.mandant_id).toBe(B)
  })
})

describe('Webhooks je Team', () => {
  it('Team B sieht, ändert und löscht keine Webhooks von A und bekommt keine Ereignisse', async () => {
    const w = await createIntegrationWebhook(db, A, { name: 'HA', url: 'https://ha.test/hook', signing_secret: 's' })
    expect(w).not.toBeNull()

    expect(await listIntegrationWebhooks(db, B)).toEqual([])
    expect(await getEnabledIntegrationWebhooks(db, B)).toEqual([])
    expect(await updateIntegrationWebhook(db, B, w!.id, { name: 'Gekapert' })).toBe(false)
    expect(await deleteIntegrationWebhook(db, B, w!.id)).toBe(false)

    expect((await listIntegrationWebhooks(db, A)).map((x) => x.name)).toEqual(['HA'])
    expect((await getEnabledIntegrationWebhooks(db, A)).map((x) => x.id)).toEqual([w!.id])

    await logWebhookDelivery(db, A, {
      id: 'd1',
      webhook_id: w!.id,
      event_type: 'de.camping-packliste.integration.test',
      event_id: 'e1',
      vacation_id: null,
      http_status: 200,
      success: true,
      error_message: null,
    })
    expect(raw.prepare('SELECT mandant_id AS m FROM integration_webhook_deliveries').all()).toEqual([{ m: A }])
    expect(await deleteIntegrationWebhook(db, A, w!.id)).toBe(true)
  })
})

describe('Pack-Zustand für Integrationen je Team', () => {
  it('nur für Urlaube des eigenen Teams; die Zeile erbt das Team des Urlaubs', async () => {
    const v = await createVacation(db, A, {
      titel: 'Sommer',
      startdatum: '2027-07-01',
      enddatum: '2027-07-10',
      reiseziel_name: 'See',
    })
    const vacationId = v!.id
    const state = {
      vacation_id: vacationId,
      percent: 50,
      complete: 0,
      phase: 'planning',
      last_progress_event_percent: null,
      departure_approaching_sent: 0,
      departure_day_sent: 0,
      trip_started_sent: 0,
      trip_ended_sent: 0,
      packed: 5,
      total: 10,
    }

    await upsertIntegrationVacationState(db, B, state)
    expect(raw.prepare('SELECT COUNT(*) AS n FROM integration_vacation_state').get()).toEqual({ n: 0 })

    await upsertIntegrationVacationState(db, A, state)
    expect(await getIntegrationVacationState(db, B, vacationId)).toBeNull()
    expect(await applyIntegrationPackingDelta(db, B, vacationId, 1)).toBeNull()
    expect((await getIntegrationVacationState(db, A, vacationId))?.packed).toBe(5)

    expect((await applyIntegrationPackingDelta(db, A, vacationId, 1))?.packed).toBe(6)
    expect(raw.prepare('SELECT mandant_id AS m FROM integration_vacation_state').all()).toEqual([{ m: A }])
  })
})
