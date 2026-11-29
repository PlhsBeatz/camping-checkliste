import { describe, expect, it } from 'vitest'
import type { Vacation, VacationCampingStay } from '@/lib/db/types'
import {
  buildReturnHomeSegment,
  buildVacationSegments,
  getTravelLegPhases,
} from '@/lib/travel-segment'
import { buildTravelTimeline, findFocusStayId, getStayTimelineState } from '@/lib/travel-timeline'

const HOME = { lat: 48.1, lng: 11.5 }

function stay(id: string, cpId: string, start: string, end: string, sort: number, lat = 46.5): VacationCampingStay {
  return {
    id,
    urlaub_id: 'u1',
    campingplatz_id: cpId,
    start_datum: start,
    end_datum: end,
    sort_index: sort,
    notizen: null,
    campingplatz: { id: cpId, name: `Platz ${cpId}`, lat, lng: 11.6 },
  } as unknown as VacationCampingStay
}

const vacation = {
  id: 'u1',
  titel: 'Test',
  startdatum: '2026-12-10',
  enddatum: '2026-12-20',
  abfahrtdatum: '2026-12-09',
} as unknown as Vacation

const stays = [
  stay('s1', 'cpA', '2026-12-10', '2026-12-14', 0, 46.5),
  stay('s2', 'cpB', '2026-12-14', '2026-12-20', 1, 45.4),
]

function build(today: string, withHome = true, list = stays) {
  const home = withHome ? HOME : null
  const travelSegments = buildVacationSegments(list, home)
  const returnSegment = home && list.length ? buildReturnHomeSegment(list[list.length - 1]!, home) : null
  const phases = getTravelLegPhases(vacation, list, travelSegments, returnSegment, new Date(`${today}T12:00:00Z`))
  return buildTravelTimeline({ vacation, stays: list, travelSegments, returnSegment, phases, today })
}

describe('buildTravelTimeline', () => {
  it('ordnet die Reise chronologisch ohne Heute-Markierung vor Reisebeginn', () => {
    const items = build('2026-11-29')
    expect(items.map((i) => (i.kind === 'leg' ? `leg:${i.legType}` : i.kind))).toEqual([
      'departure',
      'leg:arrival',
      'stay',
      'leg:transfer',
      'stay',
      'leg:return',
      'home-arrival',
    ])
    expect(items[0]).toMatchObject({ date: '2026-12-09', past: false })
    expect(items.at(-1)).toMatchObject({ date: '2026-12-20' })
  })

  it('setzt „Heute“ vor den ersten nicht erledigten Eintrag', () => {
    const items = build('2026-12-16')
    const kinds = items.map((i) => (i.kind === 'leg' ? `leg:${i.legType}` : i.kind))
    expect(kinds.indexOf('today') + 1).toBe(kinds.lastIndexOf('stay'))
    const firstStay = items.find((i) => i.kind === 'stay')
    expect(firstStay).toMatchObject({ state: 'past' })
    const transfer = items.find((i) => i.kind === 'leg' && i.legType === 'transfer')
    expect(transfer).toMatchObject({ phase: 'past' })
  })

  it('markiert am Abfahrtstag vor der Abfahrt', () => {
    const items = build('2026-12-09')
    expect(items[0]?.kind).toBe('today')
    expect(items[1]?.kind).toBe('departure')
  })

  it('ohne Heimatadresse gibt es keine An- und Heimfahrt', () => {
    const items = build('2026-11-29', false)
    const legs = items.filter((i) => i.kind === 'leg')
    expect(legs.map((l) => l.kind === 'leg' && l.legType)).toEqual(['transfer'])
  })

  it('zeigt bei gleichem Platz keinen Fahrtabschnitt', () => {
    const same = [
      stay('s1', 'cpA', '2026-12-10', '2026-12-14', 0),
      stay('s2', 'cpA', '2026-12-14', '2026-12-20', 1),
    ]
    const items = build('2026-11-29', true, same)
    expect(items.some((i) => i.kind === 'same-place')).toBe(true)
    expect(items.some((i) => i.kind === 'leg' && i.legType === 'transfer')).toBe(false)
  })

  it('liefert ohne Aufenthalte nichts und nach der Reise keine Markierung', () => {
    expect(build('2026-11-29', true, [])).toEqual([])
    expect(build('2027-01-05').some((i) => i.kind === 'today')).toBe(false)
  })
})

describe('Aufenthaltsstand', () => {
  it('unterscheidet vergangen, laufend und kommend', () => {
    expect(getStayTimelineState(stays[0]!, '2026-12-15')).toBe('past')
    expect(getStayTimelineState(stays[1]!, '2026-12-15')).toBe('current')
    expect(getStayTimelineState(stays[1]!, '2026-12-01')).toBe('upcoming')
    expect(findFocusStayId(stays, '2026-12-15')).toBe('s2')
    expect(findFocusStayId(stays, '2026-12-25')).toBeNull()
  })
})
