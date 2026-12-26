import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Offene Restzahlung (#536): Berechnung, „Jetzt wichtig“ und Push */
const push = vi.hoisted(() => ({ send: vi.fn() }))
vi.mock('@/lib/web-push', () => ({ sendPushToUser: push.send }))

import { buildAttentionFeed } from '@/lib/attention-feed'
import type { RestzahlungAttentionStay } from '@/lib/db/campingplaetze'
import type { PushNotificationPayload } from '@/lib/push-notifications'
import { berechneRestzahlung } from '@/lib/restzahlung'
import { processRestzahlungPush } from '@/lib/restzahlung-push-reminders'

/** Intl trennt Betrag und Währung mit geschütztem Leerzeichen */
const text = (s: string | undefined) => s?.replace(/\u00a0/g, ' ')

describe('berechneRestzahlung', () => {
  it('Gesamtpreis minus Anzahlung, auf Cent genau', () => {
    expect(berechneRestzahlung({ preis_gesamt: 345, anzahlung_betrag: 100, buchungsstatus: 'gebucht' })).toEqual({ offen: true, betrag: 245 })
    expect(berechneRestzahlung({ preis_gesamt: 0.3, anzahlung_betrag: 0.1 })).toEqual({ offen: true, betrag: 0.2 })
  })

  it('ohne Anzahlung ist der Gesamtpreis offen', () => {
    expect(berechneRestzahlung({ preis_gesamt: 345, anzahlung_betrag: null })).toEqual({ offen: true, betrag: 345 })
  })

  it('ohne Gesamtpreis kein geratener Betrag', () => {
    expect(berechneRestzahlung({ preis_gesamt: null, anzahlung_betrag: 100 })).toEqual({ offen: true, betrag: null })
    expect(berechneRestzahlung({ preis_gesamt: NaN })).toEqual({ offen: true, betrag: null })
  })

  it('nichts offen, wenn gedeckt, bezahlt oder storniert', () => {
    for (const b of [
      { preis_gesamt: 345, anzahlung_betrag: 345 },
      { preis_gesamt: 345, anzahlung_betrag: 400 },
      { preis_gesamt: 345, anzahlung_betrag: 100, buchungsstatus: 'bezahlt' },
      { preis_gesamt: 345, anzahlung_betrag: 100, buchungsstatus: 'storniert' },
      { preis_gesamt: null, buchungsstatus: 'bezahlt' },
    ]) {
      expect(berechneRestzahlung(b)).toEqual({ offen: false })
    }
  })
})

describe('„Jetzt wichtig“', () => {
  const eintraege = (stay: Partial<RestzahlungAttentionStay>) =>
    buildAttentionFeed({
      now: new Date('2027-05-10T10:00:00Z'),
      vacations: [],
      packingItems: [],
      packStatus: null,
      faelligkeiten: [],
      optimierungen: [],
      checklisten: [],
      snoozes: new Map(),
      includeAdminItems: true,
      includeWartungItems: true,
      includeOptimierungItems: true,
      restzahlungStays: [
        {
          id: 's1', urlaub_id: 'u1', restzahlung_faellig_am: '2027-05-15', preis_gesamt: 345, anzahlung_betrag: 100,
          waehrung: 'EUR', campingplatz_name: 'Seeblick', urlaub_titel: 'Sommer', ...stay,
        },
      ],
    }).items.filter((i) => i.kind === 'restzahlung')

  it('nennt denselben Betrag; gedeckt → kein Eintrag statt des vollen Preises', () => {
    expect(text(eintraege({})[0]?.reason)).toBe('15.05.2027 · 245,00 € · in 5 Tagen fällig')
    expect(text(eintraege({ preis_gesamt: null })[0]?.reason)).toBe('15.05.2027 · in 5 Tagen fällig')
    expect(eintraege({ anzahlung_betrag: 345 })).toEqual([])
  })
})

describe('Push 30 Tage vorher', () => {
  let raw: DatabaseSync

  beforeEach(() => {
    push.send.mockReset().mockResolvedValue({ sent: 1 })
    raw = schemaDb()
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role, push_notifications_enabled) VALUES ('u-o', 'o@example.test', 'x', 'standard', 1);
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-o', '${A}', 'owner');
      INSERT INTO push_subscriptions (id, user_id, endpoint, subscription_json) VALUES ('s', 'u-o', 'https://push.test/1', '{}');
      INSERT INTO urlaube (id, titel, startdatum, enddatum, reiseziel_name, mandant_id) VALUES ('v1', 'Sommer', '2027-07-01', '2027-07-10', 'See', '${A}');
      INSERT INTO campingplaetze (id, name, land, ort, platz_typ, mandant_id) VALUES ('c1', 'Seeblick', 'DE', 'Waren', 'Urlaubsplatz', '${A}');
    `)
  })

  const lauf = async (preis: number | null, anzahlung: number | null, waehrung = 'EUR') => {
    raw
      .prepare(
        `INSERT INTO urlaub_campingplaetze (id, urlaub_id, campingplatz_id, mandant_id, restzahlung_faellig_am, preis_gesamt, anzahlung_betrag, waehrung)
         VALUES ('st', 'v1', 'c1', ?, '2027-05-31', ?, ?, ?)`
      )
      .run(A, preis, anzahlung, waehrung)
    await processRestzahlungPush(asD1(raw), A, '2027-05-01')
    return text((push.send.mock.calls[0]?.[2] as PushNotificationPayload | undefined)?.body)
  }

  it('nennt den offenen Betrag in der Währung der Buchung', async () => {
    expect(await lauf(345, 100, 'CHF')).toBe('Seeblick · 245,00 CHF fällig am 31.05.2027')
  })

  it('ohne Gesamtpreis nur das Datum', async () => {
    expect(await lauf(null, 100)).toBe('Seeblick · fällig am 31.05.2027')
  })

  it('durch die Anzahlung gedeckt: keine Erinnerung', async () => {
    expect(await lauf(345, 345)).toBeUndefined()
    expect(push.send).not.toHaveBeenCalled()
  })
})
