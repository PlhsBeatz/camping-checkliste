import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mitreisender, PackingItem } from '@/lib/db/types'
import { filterAbreisetagItems } from '@/components/packing-list/visible-items'

const anna = { id: 'anna', name: 'Anna' } as Mitreisender
const ben = { id: 'ben', name: 'Ben' } as Mitreisender
const item = (id: string, daten: Partial<PackingItem> = {}) =>
  ({
    id,
    was: id,
    status: 'Normal',
    gepackt: false,
    mitreisenden_typ: 'pauschal',
    erst_abreisetag_gepackt: true,
    ...daten,
  }) as PackingItem
const opts = {
  listDisplayMode: 'packliste' as const,
  abreiseDatum: '2027-07-17',
  canEditPauschalEntries: true,
  vacationMitreisende: [anna, ben],
}
const nurAnna = {
  mitreisenden_typ: 'ausgewaehlte' as const,
  mitreisende: [{ mitreisender_id: 'anna', mitreisender_name: 'Anna', gepackt: false }],
}
const ids = (items: PackingItem[]) => items.map((i) => i.id)

describe('filterAbreisetagItems', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2027, 6, 15, 12))
  })
  afterEach(() => vi.useRealTimers())

  const items = [
    item('kuehlbox'),
    item('topf', { erst_abreisetag_gepackt: false }),
    item('kissen', nurAnna),
    item('keile', { status: 'Immer gepackt' }),
  ]

  it('nennt nur Einträge für den Abreisetag, ohne ausgeblendete Dauerausstattung', () => {
    expect(ids(filterAbreisetagItems(items, null, opts))).toEqual(['kuehlbox', 'kissen'])
    expect(ids(filterAbreisetagItems(items, null, { ...opts, listDisplayMode: 'alles' }))).toContain('keile')
  })

  it('folgt dem gewählten Profil', () => {
    expect(ids(filterAbreisetagItems(items, 'ben', opts))).toEqual(['kuehlbox'])
  })

  it('ist am Abreisetag, danach und ohne Datum leer', () => {
    expect(filterAbreisetagItems(items, null, { ...opts, abreiseDatum: null })).toEqual([])
    for (const tag of [17, 20]) {
      vi.setSystemTime(new Date(2027, 6, tag, 12))
      expect(filterAbreisetagItems(items, null, opts)).toEqual([])
    }
  })
})
