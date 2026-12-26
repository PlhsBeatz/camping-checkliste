import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NearbyPlaceResult } from '@/app/api/places/nearby/route'
import type { VacationCampingStay } from '@/lib/db/types'
import {
  grundGegenSuche,
  grundNachSuche,
  leseErledigte,
  merkeErledigt,
  type RastLage,
} from '@/lib/rast-vorschlag'
import {
  buildReiseModusSegments,
  findActiveSegment,
  isEligibleForRastCapture,
  luftlinienKorridorKm,
  type SegmentRoutePolylines,
} from '@/lib/travel-segment'

/** Beispielstrecke Köln → Fehmarn (OSRM), Rastanlagen © OpenStreetMap-Mitwirkende (ODbL) */
const START = { lat: 50.95, lng: 7.0 }
const ZIEL = { lat: 54.44, lng: 11.19 }
const ROUTE = "ud~uHwevi@aVggFybF~xC_fItN_~E{oUqgFezC}lAkpEi{FqgIwpCwB_`CkbBgoB~eCabChc@sxC_rE_tEym@mnLcl_@ypB{aBoeBc_JgeBy_DoaC{cAelBgpImvFo{IqxJa|AioGosCcgJnr@kgHz}CgsNtfCy`Jx{IosVdyDwcTyfQs~DeeJmzGmwGuvF}pJg{BskKaaFsuHcdKqrFalCwuJseBazBm}B{s@}lFbmAsgDyYmhPusMgqK{HwtLuqIgiN_`A}}VyeK_fBosDggDesQaiAabUqtCq`H{lCsoNa|E_tNi{BgmTgM{hI{vAuiG|bAi}JepCqwJeaAuaQkoDkzM}iNoyLkxJytOuxAggLobGgaNivGqnWcyFqo[mhAsis@y~GmdBicIxkAqrDyoBfAavGsl@icDidBq}CelDetBez@evEiiEsgF}bCo}@omE}eJolQazLq}FeoJ_lD{~HgfAigMsrHmkTipD{sD_rAubFwwDevCg`Dl}A{lMvI}vLmkJijAmtG_vIw{J{}Eul@aqMnwD_iD}cJsmFa{E{OgwKirAyhIecIsyIwaB{fEh`@ayB"
const RASTANLAGEN: Array<[number, number]> = [
  [51.1582,7.2274],
  [51.3268,7.3097],
  [51.3734,7.418],
  [51.6195,7.6891],
  [51.7492,7.6478],
  [51.9411,7.5512],
  [52.0667,7.6274],
  [52.1468,7.7353],
  [52.2088,7.8326],
  [52.2443,7.9015],
  [52.5391,8.1149],
  [52.6586,8.1683],
  [52.812,8.2148],
  [52.9081,8.3641],
  [52.9351,8.5053],
  [52.9666,8.6005],
  [53.028,8.9412],
  [53.1936,9.2886],
  [53.2556,9.429],
  [53.2994,9.5336],
  [53.3703,9.8019],
  [53.4843,10.0249],
  [53.6934,10.3236],
  [54.0688,10.7563],
  [54.3628,10.9823],
]

const STAYS = [
  { id: 's1', sort_index: 0, campingplatz: { id: 'A', name: 'A', lat: ZIEL.lat, lng: ZIEL.lng } },
] as unknown as VacationCampingStay[]

describe('Rastanlagen an der Strecke (#215)', () => {
  const segmente = buildReiseModusSegments(STAYS, START)
  const erkannt = (karte?: Map<string, SegmentRoutePolylines>) =>
    RASTANLAGEN.filter(([lat, lng]) => {
      const p = { lat, lng }
      return isEligibleForRastCapture(p, findActiveSegment(segmente, p, karte), START, karte)
    }).length

  it('mit geladener Route alle', () => {
    expect(erkannt(new Map([['home-to-s1', { polylines: [ROUTE], provider: 'google' }]]))).toBe(RASTANLAGEN.length)
  })

  it('ohne Route (Funkloch) über die Luftlinie ebenfalls', () => {
    expect(erkannt()).toBe(RASTANLAGEN.length)
  })

  it('Korridor wächst mit der Streckenlänge, bleibt aber begrenzt', () => {
    expect(luftlinienKorridorKm(START, { lat: 51.2, lng: 7 })).toBe(20)
    expect(luftlinienKorridorKm(START, ZIEL)).toBeGreaterThan(60)
    expect(luftlinienKorridorKm(START, { lat: 40, lng: 7 })).toBe(80)
  })

  it('zuhause und kurz vor dem Ziel kein Vorschlag', () => {
    for (const p of [START, { lat: 54.4, lng: 11.18 }]) {
      expect(isEligibleForRastCapture(p, findActiveSegment(segmente, p), START)).toBe(false)
    }
  })
})

const HALT = { lat: 52.3, lng: 8.9, seit: 1, bestaetigt: true }
const LAGE: RastLage = {
  modulAn: true,
  darfSpeichern: true,
  reisetag: true,
  gpsAn: true,
  verweigert: false,
  position: HALT,
  zuUngenau: false,
  halt: HALT,
  anStrecke: true,
  gespeicherte: [],
  erledigte: [],
}
const inMetern = (m: number) => ({ lat: HALT.lat + m / 111_320, lng: HALT.lng })
const ort = (m: number) => inMetern(m) as NearbyPlaceResult

describe('Gründe für und gegen einen Vorschlag', () => {
  it.each<[Partial<RastLage>, ReturnType<typeof grundGegenSuche>]>([
    [{}, null],
    [{ modulAn: false }, 'modulAus'],
    [{ darfSpeichern: false }, 'keinRecht'],
    [{ gpsAn: false }, 'gpsAus'],
    [{ gpsAn: false, reisetag: false }, 'keinReisetag'],
    [{ reisetag: false }, 'keinReisetag'],
    [{ verweigert: true }, 'verweigert'],
    [{ position: null }, 'wartetAufGps'],
    [{ position: null, zuUngenau: true }, 'zuUngenau'],
    [{ halt: null }, 'inBewegung'],
    [{ halt: { ...HALT, bestaetigt: false } }, 'inBewegung'],
    [{ anStrecke: false }, 'nichtAnStrecke'],
    [{ erledigte: [inMetern(400)] }, 'schonErledigt'],
    [{ gespeicherte: [inMetern(200)] }, 'schonGespeichert'],
    [{ gespeicherte: [inMetern(900)], erledigte: [inMetern(900)] }, null],
  ])('%o → %s', (abweichung, grund) => {
    expect(grundGegenSuche({ ...LAGE, ...abweichung })).toBe(grund)
  })

  it('Ortssuche: nur ein Ort in der Nähe führt zum Vorschlag (Stau auf freier Strecke nicht)', () => {
    expect(grundNachSuche(HALT, null)).toBe('sucht')
    expect(grundNachSuche(HALT, { status: 'fehler' })).toBe('sucheFehlgeschlagen')
    expect(grundNachSuche(HALT, { status: 'fertig', orte: [] })).toBe('keinOrt')
    expect(grundNachSuche(HALT, { status: 'fertig', orte: [ort(450)] })).toBe('keinOrt')
    expect(grundNachSuche(HALT, { status: 'fertig', orte: [ort(120)] })).toBe('vorschlag')
  })
})

describe('Beantwortete Halte', () => {
  beforeEach(() => {
    const speicher = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => speicher.get(k) ?? null,
      setItem: (k: string, v: string) => void speicher.set(k, v),
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('gelten sechs Stunden', () => {
    merkeErledigt(HALT, 0)
    expect(leseErledigte(5 * 3_600_000)).toHaveLength(1)
    expect(leseErledigte(7 * 3_600_000)).toHaveLength(0)
  })

  it('kaputter Speicherinhalt stört nicht', () => {
    sessionStorage.setItem('campcheck.rast-erledigt', '{kaputt')
    expect(leseErledigte()).toEqual([])
  })
})
