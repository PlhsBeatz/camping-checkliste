import { describe, expect, it } from 'vitest'
import type { PackingItem } from '@/lib/db/types'
import { applyPackingSyncPatches } from '@/lib/packing-sync-apply'

function item(overrides: Partial<PackingItem> = {}): PackingItem {
  return {
    id: 'i1',
    packliste_id: 'p1',
    gegenstand_id: 'g1',
    anzahl: 1,
    gepackt: false,
    mitreisenden_typ: 'pauschal',
    was: 'Zelt',
    kategorie: 'Schlafen',
    hauptkategorie: 'Camping',
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('applyPackingSyncPatches', () => {
  it('ohne Patches bleibt die Liste identisch', () => {
    const items = [item()]
    expect(applyPackingSyncPatches(items, [])).toBe(items)
  })

  it('item-gepackt: setzt gepackt und lässt andere Einträge unverändert', () => {
    const other = item({ id: 'i2' })
    const out = applyPackingSyncPatches([item(), other], [{ op: 'item-gepackt', id: 'i1', gepackt: true }])
    expect(out[0]?.gepackt).toBe(true)
    expect(out[1]).toBe(other)
  })

  it('item-gepackt: Entpacken löscht die Vormerkung', () => {
    const out = applyPackingSyncPatches(
      [item({ gepackt: true, gepackt_vorgemerkt: true, gepackt_vorgemerkt_durch: 'kind' })],
      [{ op: 'item-gepackt', id: 'i1', gepackt: false }]
    )
    expect(out[0]).toMatchObject({ gepackt: false, gepackt_vorgemerkt: false, gepackt_vorgemerkt_durch: undefined })
  })

  it('item-gepackt: Vormerkung ändert gepackt nicht', () => {
    const out = applyPackingSyncPatches(
      [item()],
      [{ op: 'item-gepackt', id: 'i1', gepackt: true, gepackt_vorgemerkt: true, gepackt_vorgemerkt_durch: 'm1' }]
    )
    expect(out[0]).toMatchObject({ gepackt: false, gepackt_vorgemerkt: true, gepackt_vorgemerkt_durch: 'm1' })
  })

  it('item-gepackt: Entpacken (Rückgängig) setzt gepackt zurück (#315)', () => {
    const out = applyPackingSyncPatches(
      [item({ gepackt: true })],
      [{ op: 'item-gepackt', id: 'i1', gepackt: false }]
    )
    expect(out[0]?.gepackt).toBe(false)
  })

  it('item-gepackt: Kind entfernt eigene Vormerkung – gepackt bleibt unverändert', () => {
    const out = applyPackingSyncPatches(
      [item({ gepackt: true, gepackt_vorgemerkt: true, gepackt_vorgemerkt_durch: 'kind' })],
      [{ op: 'item-gepackt', id: 'i1', gepackt: false, gepackt_vorgemerkt: false, gepackt_vorgemerkt_durch: null }]
    )
    expect(out[0]).toMatchObject({ gepackt: true, gepackt_vorgemerkt: false, gepackt_vorgemerkt_durch: undefined })
  })

  it('item-gepackt: Bestätigung der Vormerkung setzt gepackt und löscht Vormerkung', () => {
    const out = applyPackingSyncPatches(
      [item({ gepackt_vorgemerkt: true, gepackt_vorgemerkt_durch: 'kind' })],
      [{ op: 'item-gepackt', id: 'i1', gepackt: true, gepackt_vorgemerkt: false, gepackt_vorgemerkt_durch: null }]
    )
    expect(out[0]).toMatchObject({ gepackt: true, gepackt_vorgemerkt: false, gepackt_vorgemerkt_durch: undefined })
  })

  it('mitreisender-gepackt: Bestätigung der Vormerkung setzt gepackt', () => {
    const out = applyPackingSyncPatches(
      [
        item({
          mitreisenden_typ: 'ausgewaehlte',
          mitreisende: [{ mitreisender_id: 'm1', mitreisender_name: 'Anna', gepackt: false, gepackt_vorgemerkt: true }],
        }),
      ],
      [{ op: 'mitreisender-gepackt', id: 'i1', mitreisenderId: 'm1', gepackt: true, gepackt_vorgemerkt: false }]
    )
    expect(out[0]?.mitreisende?.[0]).toMatchObject({ gepackt: true, gepackt_vorgemerkt: false })
  })

  it('mitreisender-gepackt: aktualisiert vorhandene und ergänzt fehlende Mitreisende', () => {
    const base = item({
      mitreisenden_typ: 'ausgewaehlte',
      mitreisende: [{ mitreisender_id: 'm1', mitreisender_name: 'Anna', gepackt: false }],
    })
    const out = applyPackingSyncPatches(
      [base],
      [
        { op: 'mitreisender-gepackt', id: 'i1', mitreisenderId: 'm1', gepackt: true },
        { op: 'mitreisender-gepackt', id: 'i1', mitreisenderId: 'm2', gepackt: true, mitreisenderName: 'Ben' },
      ]
    )
    expect(out[0]?.mitreisende).toEqual([
      { mitreisender_id: 'm1', mitreisender_name: 'Anna', gepackt: true },
      { mitreisender_id: 'm2', mitreisender_name: 'Ben', gepackt: true },
    ])
    // Original unverändert (immutable)
    expect(base.mitreisende?.[0]?.gepackt).toBe(false)
  })

  it('mitreisender-gepackt: Entpacken eines unbekannten Mitreisenden ist ein No-op', () => {
    const base = item({ mitreisende: [] })
    const out = applyPackingSyncPatches(
      [base],
      [{ op: 'mitreisender-gepackt', id: 'i1', mitreisenderId: 'mX', gepackt: false }]
    )
    expect(out[0]).toBe(base)
  })

  it('gruppe-gepackt: nur bekannte Gruppen werden geändert', () => {
    const base = item({ gruppen: [{ id: 'x', gruppe_id: 'gr1', gepackt: true, gepackt_vorgemerkt: true }] })
    const out = applyPackingSyncPatches(
      [base],
      [
        { op: 'gruppe-gepackt', id: 'i1', gruppeId: 'gr1', gepackt: false },
        { op: 'gruppe-gepackt', id: 'i1', gruppeId: 'unbekannt', gepackt: true },
      ]
    )
    expect(out[0]?.gruppen).toEqual([
      { id: 'x', gruppe_id: 'gr1', gepackt: false, gepackt_vorgemerkt: false, gepackt_vorgemerkt_durch: null },
    ])
  })
})
