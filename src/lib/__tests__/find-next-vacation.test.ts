import { describe, expect, it } from 'vitest'
import type { Vacation } from '@/lib/db/types'
import { findNextVacation } from '@/app/packliste/_lib/find-next-vacation'

const v = (id: string, startdatum: string) => ({ id, startdatum }) as Vacation
const NOW = new Date('2026-06-15T12:00:00')

describe('findNextVacation', () => {
  it('liefert null ohne Urlaube', () => {
    expect(findNextVacation([], NOW)).toBeNull()
  })

  it('wählt den nächsten kommenden Urlaub', () => {
    const list = [v('spaet', '2026-09-01'), v('alt', '2026-01-01'), v('bald', '2026-07-01')]
    expect(findNextVacation(list, NOW)?.id).toBe('bald')
  })

  it('zählt einen heute beginnenden Urlaub als kommend', () => {
    const list = [v('heute', '2026-06-15'), v('bald', '2026-07-01')]
    expect(findNextVacation(list, NOW)?.id).toBe('heute')
  })

  it('fällt ohne kommende Urlaube auf den zuletzt begonnenen zurück', () => {
    const list = [v('alt', '2025-05-01'), v('neuer', '2026-03-01')]
    expect(findNextVacation(list, NOW)?.id).toBe('neuer')
  })

  it('verändert die übergebene Liste nicht', () => {
    const list = [v('b', '2026-09-01'), v('a', '2026-07-01')]
    findNextVacation(list, NOW)
    expect(list.map((x) => x.id)).toEqual(['b', 'a'])
  })
})
