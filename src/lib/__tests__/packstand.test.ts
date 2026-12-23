import { describe, expect, it } from 'vitest'
import type { Mitreisender, PackingItem } from '@/lib/db/types'
import { berechnePackstaende } from '@/components/packing-list/packstand'

const person = (id: string, gruppe_id = 'g1') => ({ id, name: id, gruppe_id }) as Mitreisender
const item = (daten: Partial<PackingItem>) =>
  ({ id: 'x', was: 'x', status: 'Normal', gepackt: false, mitreisenden_typ: 'pauschal', ...daten }) as PackingItem
const zu = (mitreisender_id: string, gepackt = false, gepackt_vorgemerkt = false) => ({
  mitreisender_id,
  mitreisender_name: mitreisender_id,
  gepackt,
  gepackt_vorgemerkt,
})

const anna = person('anna')
const ben = person('ben')
const oma = person('oma', 'g2')
const filter = (vacationMitreisende: Mitreisender[]) => ({
  listDisplayMode: 'packliste' as const,
  canEditPauschalEntries: true,
  vacationMitreisende,
  pauschalGruppenFilter: 'alle' as const,
  multiGroupActive: false,
  ownGruppeId: 'g1',
})

describe('berechnePackstaende (#508)', () => {
  const items = [
    item({ gepackt: true }),
    item({ mitreisenden_typ: 'alle', mitreisende: [zu('anna', true), zu('ben', false, true)] }),
    item({ mitreisenden_typ: 'ausgewaehlte', mitreisende: [zu('anna')] }),
    item({ status: 'Immer gepackt', gepackt: true }),
  ]

  it('Person: nur eigene Einträge; Alle: jede Person einzeln plus gemeinsame', () => {
    expect(berechnePackstaende(items, [anna, ben], [anna, ben], filter([anna, ben]), true)).toEqual({
      alle: { gepackt: 2, gesamt: 4 },
      personen: { anna: { gepackt: 1, gesamt: 2 }, ben: { gepackt: 0, gesamt: 1 } },
    })
  })

  it('Vorgemerktes zählt nur ohne Bestätigungspflicht der Erwachsenen', () => {
    expect(berechnePackstaende(items, [ben], [anna, ben], filter([anna, ben]), false).personen.ben).toEqual({
      gepackt: 1,
      gesamt: 1,
    })
  })

  it('Dauerausstattung zählt mit, sobald sie angezeigt wird', () => {
    const alles = { ...filter([anna, ben]), listDisplayMode: 'alles' as const }
    expect(berechnePackstaende(items, [], [anna, ben], alles, true).alle).toEqual({ gepackt: 3, gesamt: 5 })
  })

  it('„Alle“ umfasst nur den eigenen Haushalt, andere Personen haben ihren eigenen Stand', () => {
    const mitOma = [item({ mitreisenden_typ: 'alle', mitreisende: [zu('anna'), zu('oma', true)] })]
    expect(berechnePackstaende(mitOma, [anna, oma], [anna], filter([anna, oma]), true)).toEqual({
      alle: { gepackt: 0, gesamt: 1 },
      personen: { anna: { gepackt: 0, gesamt: 1 }, oma: { gepackt: 1, gesamt: 1 } },
    })
  })
})
