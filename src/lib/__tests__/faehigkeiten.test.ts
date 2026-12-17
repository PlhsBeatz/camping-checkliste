import { describe, expect, it } from 'vitest'
import * as F from '@/lib/faehigkeiten'
import { USER_ROLES, type UserRole } from '@/lib/user-roles'
import { userRoleLabel } from '@/lib/user-role-labels'

type RollenFaehigkeit = (a: { role: UserRole }) => boolean

/**
 * Rechte-Matrix (#348): welche Rolle darf was. Ändert sich hier etwas, ändert sich das
 * Verhalten der App – bei der Umbenennung der Rollen (#402) ist sie gleich geblieben; Gäste haben bis #406 keine Fähigkeiten.
 */
const MATRIX: Record<string, [RollenFaehigkeit, Record<UserRole, boolean>]> = {
  canManageStammdaten: [F.canManageStammdaten, { owner: true, admin: true, member: false, guest: false }],
  canManageMembers: [F.canManageMembers, { owner: true, admin: true, member: false, guest: false }],
  canManageOwners: [F.canManageOwners, { owner: true, admin: false, member: false, guest: false }],
  canManageIntegrations: [F.canManageIntegrations, { owner: true, admin: false, member: false, guest: false }],
  canManageBackups: [F.canManageBackups, { owner: true, admin: false, member: false, guest: false }],
  canAccessSystemSettings: [F.canAccessSystemSettings, { owner: true, admin: false, member: false, guest: false }],
  canViewApiNutzung: [F.canViewApiNutzung, { owner: true, admin: false, member: false, guest: false }],
  canSeeAllVacations: [F.canSeeAllVacations, { owner: true, admin: true, member: false, guest: false }],
  canEditVacations: [F.canEditVacations, { owner: true, admin: true, member: false, guest: false }],
  canImportBookingMail: [F.canImportBookingMail, { owner: true, admin: true, member: false, guest: false }],
  canManageBookingImports: [F.canManageBookingImports, { owner: true, admin: true, member: false, guest: false }],
  canPackForAll: [F.canPackForAll, { owner: true, admin: true, member: false, guest: false }],
  canManageSuggestions: [F.canManageSuggestions, { owner: true, admin: true, member: false, guest: false }],
  canReceiveOptimierungPush: [F.canReceiveOptimierungPush, { owner: true, admin: true, member: false, guest: false }],
  canAccessTeamBereich: [F.canAccessTeamBereich, { owner: true, admin: true, member: true, guest: false }],
  zugriffUeberTeilnahme: [F.zugriffUeberTeilnahme, { owner: false, admin: false, member: true, guest: true }],
}

describe('Rechte-Matrix nach Rolle', () => {
  for (const [name, [faehigkeit, erwartet]] of Object.entries(MATRIX)) {
    it(name, () => {
      for (const role of USER_ROLES) expect(faehigkeit({ role }), `${name} für ${role}`).toBe(erwartet[role])
    })
  }

  it('Rollenvergabe: Inhaber-Rolle nur durch Inhaber', () => {
    expect(F.assignableRoles({ role: 'owner' })).toEqual(['owner', 'admin', 'member'])
    expect(F.assignableRoles({ role: 'admin' })).toEqual(['admin', 'member'])
    expect(F.canManageUserWithRole({ role: 'admin' }, 'member')).toBe(true)
    expect(F.canManageUserWithRole({ role: 'admin' }, 'owner')).toBe(false)
    expect(F.canManageUserWithRole({ role: 'owner' }, 'owner')).toBe(true)
    expect(F.canManageUserWithRole({ role: 'member' }, 'member')).toBe(false)
  })
})

describe('Fähigkeiten mit Personentyp und Einzelrechten', () => {
  const erwachsen = { role: 'member' as const, personentyp: 'erwachsen' as const, gruppeId: 'g1', mitreisenderId: 'm1' }
  const kind = { role: 'member' as const, personentyp: 'kind' as const, gruppeId: 'g1', mitreisenderId: 'k1' }

  it('andere Profile wählen: Admins und erwachsene Mitglieder', () => {
    expect(F.canSelectOtherProfiles({ role: 'admin' })).toBe(true)
    expect(F.canSelectOtherProfiles(erwachsen)).toBe(true)
    expect(F.canSelectOtherProfiles(kind)).toBe(false)
  })

  it('Wartung/Optimierung/Pauschal: Admin immer, Mitglieder über Einzelrechte', () => {
    expect(F.canReadWartung({ role: 'admin' })).toBe(true)
    expect(F.canReadWartung(erwachsen)).toBe(false)
    expect(F.canReadWartung({ ...erwachsen, permissions: ['can_write_wartung'] })).toBe(true)
    expect(F.canWriteWartung({ ...erwachsen, permissions: ['can_read_wartung'] })).toBe(false)
    expect(F.canReadOptimierung({ ...erwachsen, permissions: ['can_read_optimierung'] })).toBe(true)
    expect(F.canWriteOptimierung({ ...erwachsen, permissions: ['can_read_optimierung'] })).toBe(false)
    expect(F.canEditPauschalEntries({ ...kind, permissions: ['can_edit_pauschal_entries'] })).toBe(true)
  })

  it('Elternkontrolle nur für Kinder mit Flag', () => {
    const flag = ['gepackt_erfordert_elternkontrolle']
    expect(F.gepacktRequiresParentApproval({ ...kind, permissions: flag })).toBe(true)
    expect(F.gepacktRequiresParentApproval(kind)).toBe(false)
    expect(F.gepacktRequiresParentApproval({ ...erwachsen, permissions: flag })).toBe(false)
    expect(F.gepacktRequiresParentApproval({ role: 'admin', personentyp: 'kind', permissions: flag })).toBe(false)
  })

  it('Vorgemerkt freigeben: Admin oder Erwachsener derselben Gruppe', () => {
    const flag = ['gepackt_erfordert_elternkontrolle']
    const kindStamm = { personentyp: 'kind' as const, gruppe_id: 'g1' }
    expect(F.canConfirmVorgemerktForChild({ role: 'admin' }, kindStamm, [])).toBe(true)
    expect(F.canConfirmVorgemerktForChild(erwachsen, kindStamm, flag)).toBe(true)
    expect(F.canConfirmVorgemerktForChild(erwachsen, { ...kindStamm, gruppe_id: 'g2' }, flag)).toBe(false)
    expect(F.canConfirmVorgemerktForChild(erwachsen, kindStamm, [])).toBe(false)
    expect(F.canConfirmVorgemerktForChild(kind, kindStamm, flag)).toBe(false)
  })

  it('Packprofil bearbeiten: Teilnahme nötig, dann Admin, Gruppe bzw. eigenes Profil', () => {
    const ziel = { id: 'k1', personentyp: 'kind' as const, gruppe_id: 'g1' }
    expect(F.canEditPackProfileForMitreisender({ role: 'admin' }, ziel, [])).toBe(false)
    expect(F.canEditPackProfileForMitreisender({ role: 'admin' }, ziel, ['k1'])).toBe(true)
    expect(F.canEditPackProfileForMitreisender(erwachsen, ziel, ['k1'])).toBe(true)
    expect(F.canEditPackProfileForMitreisender(erwachsen, { ...ziel, gruppe_id: 'g2' }, ['k1'])).toBe(false)
    expect(F.canEditPackProfileForMitreisender(kind, ziel, ['k1'])).toBe(true)
    expect(F.canEditPackProfileForMitreisender(kind, { ...ziel, id: 'k2' }, ['k2'])).toBe(false)
  })
})

describe('Anzeigenamen der Rollen', () => {
  it('jede Rolle hat einen kurzen und ausführlichen Namen', () => {
    for (const role of USER_ROLES) {
      expect(userRoleLabel(role)).toBeTruthy()
      expect(userRoleLabel(role, { ausfuehrlich: true })).toBeTruthy()
    }
    expect(userRoleLabel('owner')).toBe('Inhaber')
    expect(userRoleLabel('guest')).toBe('Gast')
    expect(userRoleLabel(null)).toBe('')
  })
})

describe('Gast (#406): packt im gemeinsamen Urlaub wie ein Mitglied', () => {
  const gast = { role: 'guest' as const, personentyp: 'erwachsen' as const, gruppeId: 'g-gast', mitreisenderId: 'm-gast' }
  const gastKind = { role: 'guest' as const, personentyp: 'kind' as const, gruppeId: 'g-gast', mitreisenderId: 'k-gast' }

  it('eigener Haushalt ja, Haushalt des Gastgebers nein', () => {
    const teilnehmer = ['m-gast', 'k-gast', 'm-host']
    expect(F.canSelectOtherProfiles(gast)).toBe(true)
    expect(F.canEditPackProfileForMitreisender(gast, { id: 'k-gast', personentyp: 'kind', gruppe_id: 'g-gast' }, teilnehmer)).toBe(true)
    expect(F.canEditPackProfileForMitreisender(gast, { id: 'm-host', personentyp: 'erwachsen', gruppe_id: 'g-host' }, teilnehmer)).toBe(false)
    expect(F.canEditPackProfileForMitreisender(gastKind, { id: 'k-gast', personentyp: 'kind', gruppe_id: 'g-gast' }, teilnehmer)).toBe(true)
    expect(F.canEditPackProfileForMitreisender(gastKind, { id: 'm-gast', personentyp: 'erwachsen', gruppe_id: 'g-gast' }, teilnehmer)).toBe(false)
  })

  it('Vorgemerkt bei eigenen Kindern freigeben, sonst keine Verwaltungsrechte', () => {
    const flag = ['gepackt_erfordert_elternkontrolle']
    expect(F.canConfirmVorgemerktForChild(gast, { personentyp: 'kind', gruppe_id: 'g-gast' }, flag)).toBe(true)
    expect(F.canConfirmVorgemerktForChild(gast, { personentyp: 'kind', gruppe_id: 'g-host' }, flag)).toBe(false)
    expect(F.canPackForAll(gast)).toBe(false)
    expect(F.canReadWartung(gast)).toBe(false)
  })
})
