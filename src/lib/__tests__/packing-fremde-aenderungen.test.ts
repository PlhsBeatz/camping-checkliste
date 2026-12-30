import { describe, expect, it } from 'vitest'
import type { PackingItem } from '@/lib/db/types'
import { findeFremdeAenderungen, GANZER_EINTRAG } from '@/lib/packing-fremde-aenderungen'

const gemeinsam = (id: string, felder: Partial<PackingItem> = {}) =>
  ({ id, was: id, mitreisenden_typ: 'pauschal', gepackt: false, ...felder }) as PackingItem
const persoenlich = (id: string, gepackt: Record<string, boolean>, felder: Partial<PackingItem> = {}) =>
  ({
    id,
    was: id,
    mitreisenden_typ: 'ausgewaehlte',
    gepackt: false,
    mitreisende: Object.entries(gepackt).map(([p, g]) => ({ mitreisender_id: p, mitreisender_name: p, gepackt: g })),
    ...felder,
  }) as PackingItem

const alsObjekt = (vorher: PackingItem[], nachher: PackingItem[]) =>
  Object.fromEntries([...findeFremdeAenderungen(vorher, nachher)].map(([id, p]) => [id, [...p]]))

describe('findeFremdeAenderungen', () => {
  it('meldet nichts, wenn das Echo nur den eigenen Haken wiederholt', () => {
    const stand = [gemeinsam('Topf', { gepackt: true }), persoenlich('Jacke', { anna: true })]
    expect(alsObjekt(stand, structuredClone(stand))).toEqual({})
  })

  it('meldet gemeinsame Einträge als Ganzes', () => {
    expect(alsObjekt([gemeinsam('Topf')], [gemeinsam('Topf', { gepackt: true })])).toEqual({ Topf: [GANZER_EINTRAG] })
  })

  it('nennt nur die Person, deren Packstand sich ändert', () => {
    expect(
      alsObjekt([persoenlich('Jacke', { anna: false, ben: true })], [persoenlich('Jacke', { anna: true, ben: true })])
    ).toEqual({ Jacke: ['anna'] })
  })

  it('meldet Vormerkungen und Haushalte', () => {
    const gruppe = (gepackt: boolean) =>
      gemeinsam('Zelt', { gruppen: [{ gruppe_id: 'g1', gepackt }] as PackingItem['gruppen'] })
    expect(alsObjekt([gruppe(false)], [gruppe(true)])).toEqual({ Zelt: [GANZER_EINTRAG] })
    expect(alsObjekt([gemeinsam('Topf')], [gemeinsam('Topf', { gepackt_vorgemerkt: true })])).toEqual({
      Topf: [GANZER_EINTRAG],
    })
  })

  it('übergeht neue Einträge und Änderungen ohne Packstand', () => {
    expect(alsObjekt([gemeinsam('Topf')], [gemeinsam('Topf', { anzahl: 3 }), gemeinsam('Neu', { gepackt: true })])).toEqual({})
  })
})
