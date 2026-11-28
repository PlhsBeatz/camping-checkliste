import { describe, expect, it } from 'vitest'
import { toReadonlyPackliste } from '@/lib/packliste-readonly'
import type { PackingItem } from '@/lib/db/types'

describe('packliste-readonly', () => {
  const item = (p: Partial<PackingItem>): PackingItem => ({
    id: 'x',
    packliste_id: 'p',
    gegenstand_id: 'g',
    anzahl: 1,
    gepackt: false,
    mitreisenden_typ: 'pauschal',
    was: 'Ding',
    kategorie: 'K',
    hauptkategorie: 'H',
    created_at: '',
    ...p,
  })

  it('gruppiert nach Haupt-/Kategorie und zählt Gepacktes', () => {
    const res = toReadonlyPackliste({ titel: 'Sommer', startdatum: '2026-07-01', enddatum: '2026-07-14' }, [
      item({ was: 'B', hauptkategorie: 'Küche', kategorie: 'Kochen', orderHk: 2, orderK: 1 }),
      item({ was: 'A', hauptkategorie: 'Schlafen', kategorie: 'Zelt', orderHk: 1, orderK: 1, gepackt: true }),
      item({
        was: 'Schlafsack',
        hauptkategorie: 'Schlafen',
        kategorie: 'Zelt',
        orderHk: 1,
        orderK: 1,
        mitreisenden_typ: 'alle',
        bemerkung: '  ',
        mitreisende: [
          { mitreisender_id: 'm1', mitreisender_name: 'Anna', gepackt: true },
          { mitreisender_id: 'm2', mitreisender_name: 'Ben', gepackt: false },
        ],
      }),
    ])
    expect(res.groups.map((g) => g.hauptkategorie)).toEqual(['Schlafen', 'Küche'])
    expect(res.total).toBe(3)
    expect(res.gepackt).toBe(1)
    const schlafsack = res.groups[0]!.kategorien[0]!.items[1]!
    expect(schlafsack.gepackt).toBe(false)
    expect(schlafsack.bemerkung).toBeNull()
    expect(schlafsack.personen).toEqual([
      { name: 'Anna', gepackt: true },
      { name: 'Ben', gepackt: false },
    ])
  })
})
