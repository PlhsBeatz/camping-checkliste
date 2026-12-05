/**
 * Benutzerkontext für API-Routen. Die eigentlichen Rechte stehen in `faehigkeiten.ts` (#348)
 * und werden hier re-exportiert.
 */

import type { UserRole } from './user-roles'
import type { D1Database } from '@cloudflare/workers-types'
import { getMitreisenderStammdaten } from '@/lib/db/mitreisende'
import { getMitreisendeBerechtigungen } from '@/lib/db/users'
import type { Personentyp } from '@/lib/db/types'
import { canManageStammdaten } from './faehigkeiten'

/** Fähigkeits-Funktionen (#348) – Rollen nur dort prüfen */
export * from './faehigkeiten'

export interface UserContext {
  userId: string
  email: string
  role: UserRole
  mitreisenderId: string | null
  /** Personentyp des verknüpften Mitreisenden */
  personentyp: Personentyp | null
  /** Reisegruppe des verknüpften Mitreisenden */
  gruppeId: string | null
  permissions: string[]
}

/** Konfigurationsbereiche (Einstellungen, Stammdaten) */
export function canAccessConfig(ctx: Pick<UserContext, 'role'>): boolean {
  return canManageStammdaten(ctx)
}

export function canWriteEquipment(ctx: Pick<UserContext, 'role'>): boolean {
  return canManageStammdaten(ctx)
}

export function hasPermission(ctx: UserContext, key: string): boolean {
  return ctx.permissions.includes(key)
}

export async function buildUserContext(
  db: D1Database,
  session: { id: string; email: string; role: UserRole; mitreisender_id: string | null }
): Promise<UserContext> {
  let permissions: string[] = []
  let personentyp: Personentyp | null = null
  let gruppeId: string | null = null

  if (session.mitreisender_id) {
    permissions = await getMitreisendeBerechtigungen(db, session.mitreisender_id)
    const stamm = await getMitreisenderStammdaten(db, session.mitreisender_id)
    if (stamm) {
      personentyp = stamm.personentyp
      gruppeId = stamm.gruppe_id
    }
  }

  return {
    userId: session.id,
    email: session.email,
    role: session.role,
    mitreisenderId: session.mitreisender_id,
    personentyp,
    gruppeId,
    permissions,
  }
}
