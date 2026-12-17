import { describe, expect, it } from 'vitest'
import type { Mitreisender } from '@/lib/db/types'
import { resolveOwnGruppeId } from '@/lib/pack-profile-groups'

const m = (id: string, gruppe_id: string, urlaub_standard_mitnehmen = false): Mitreisender => ({
  id,
  name: id,
  is_default_member: false,
  gruppe_id,
  urlaub_standard_mitnehmen,
  created_at: '',
})

/** #452: eigene Reisegruppe ohne fest verdrahtete Bestands-ID */
describe('resolveOwnGruppeId', () => {
  it('verknüpfter Mitreisender gewinnt', () => {
    expect(resolveOwnGruppeId('g-eigen', [m('a', 'g-standard', true)])).toBe('g-eigen')
  })

  it('sonst der standardmäßig mitgenommene Haushalt – auch mit anderer ID als grp-familie', () => {
    expect(resolveOwnGruppeId(null, [m('a', 'g-oma'), m('b', 'g-team-b-familie', true)])).toBe('g-team-b-familie')
  })

  it('sonst die erste Gruppe, ohne Gruppen null', () => {
    expect(resolveOwnGruppeId(null, [m('a', 'g-oma'), m('b', 'g-opa')])).toBe('g-oma')
    expect(resolveOwnGruppeId(undefined, [])).toBeNull()
  })
})
