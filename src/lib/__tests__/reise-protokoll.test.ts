import { describe, expect, it } from 'vitest'
import { LEERER_HALT_ZUSTAND, verarbeiteMessung } from '@/lib/halt-erkennung'
import {
  messungenAusProtokoll,
  ohneHeimatort,
  protokollDatei,
  type ProtokollEintrag,
  type ProtokollEreignis,
} from '@/lib/reise-protokoll'

const HEIMAT = { lat: 50.95, lng: 7 }
const nordlich = (m: number) => ({ lat: HEIMAT.lat + m / 111_320, lng: HEIMAT.lng })
const gps = (m: number, genauigkeitM = 10): ProtokollEreignis => ({
  typ: 'gps',
  ...nordlich(m),
  genauigkeitM,
  tempo: null,
  alterMs: 0,
})

describe('Reiseprotokoll (#215)', () => {
  it('lässt Orte rund ums Zuhause weg, die Messung selbst bleibt', () => {
    const nah = ohneHeimatort(gps(1500), HEIMAT)
    expect(nah).toMatchObject({ typ: 'gps', ortWeg: true, genauigkeitM: 10 })
    expect(nah).not.toHaveProperty('lat')
    expect(nah).not.toHaveProperty('lng')
    expect(ohneHeimatort(gps(2500), HEIMAT)).toEqual(gps(2500))
  })

  it('grobe Position: zählt als Heimatnähe, wenn das Zuhause im Fehlerkreis liegen kann', () => {
    expect(ohneHeimatort(gps(3000, 1500), HEIMAT)).not.toHaveProperty('lat')
  })

  it('ohne bekannten Heimatort wird kein Ort festgehalten', () => {
    expect(ohneHeimatort(gps(100_000), null)).not.toHaveProperty('lat')
    expect(ohneHeimatort({ typ: 'markierung', lage: null, ...nordlich(100_000) }, null)).not.toHaveProperty('lat')
  })

  it('aus der gespeicherten Datei lässt sich der Halt nachstellen', () => {
    const eintraege: ProtokollEintrag[] = [
      { t: 0, online: true, typ: 'start' },
      { ...gps(50_000), t: 500, online: true, verworfen: 'alt' } as ProtokollEintrag,
      ...Array.from({ length: 12 }, (_, i) => ({ ...gps(80_000 + i), t: 1000 + i * 1000, online: false })),
      { t: 14_000, online: false, typ: 'gpsFehler', code: 3 },
    ]
    const datei = JSON.parse(
      protokollDatei(eintraege, { app: '1', geraet: 'Test', zeitzone: 'Europe/Berlin', exportiert: '' })
    ) as { format: number; eintraege: ProtokollEintrag[] }
    const messungen = messungenAusProtokoll(datei.eintraege)
    expect(datei.format).toBe(1)
    expect(messungen).toHaveLength(12)
    expect(messungen.reduce(verarbeiteMessung, LEERER_HALT_ZUSTAND).halt).not.toBeNull()
  })
})
