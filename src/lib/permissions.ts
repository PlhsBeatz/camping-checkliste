/**
 * Benutzerkontext für API-Routen. Die eigentlichen Rechte stehen in `faehigkeiten.ts` (#348)
 * und werden hier re-exportiert.
 */

import type { UserRole } from './user-roles'
import type { D1Database } from '@cloudflare/workers-types'
import type { MandantKontext, Mitgliedschaft } from '@/lib/db/mitgliedschaften'
import { getMitreisenderStammdaten } from '@/lib/db/mitreisende'
import { getMitreisendeBerechtigungen } from '@/lib/db/users'
import type { Personentyp } from '@/lib/db/types'
import { canManageStammdaten } from './faehigkeiten'
import { resolveLocale, type Locale } from '@/i18n/config'

/** Fähigkeits-Funktionen (#348) – Rollen nur dort prüfen */
export * from './faehigkeiten'

export interface UserContext {
  userId: string
  email: string
  /** Aktives Team (Mandant) der Anfrage */
  mandantId: string
  mandant: MandantKontext
  /** Sprache für Texte an diesen Nutzer (#414): Nutzer → Team → Standard */
  sprache: Locale
  /** Rolle im aktiven Team (`mandant_mitglieder.rolle`) */
  role: UserRole
  /** Verknüpfter Mitreisender im aktiven Team */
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
  user: { id: string; email: string; sprache?: string | null },
  mitgliedschaft: Mitgliedschaft
): Promise<UserContext> {
  let permissions: string[] = []
  let personentyp: Personentyp | null = null
  let gruppeId: string | null = null
  const mitreisenderId = mitgliedschaft.mitreisenderId

  if (mitreisenderId) {
    permissions = await getMitreisendeBerechtigungen(db, mitgliedschaft.mandantId, mitreisenderId)
    const stamm = await getMitreisenderStammdaten(db, mitgliedschaft.mandantId, mitreisenderId)
    if (stamm) {
      personentyp = stamm.personentyp
      gruppeId = stamm.gruppe_id
    }
  }

  return {
    userId: user.id,
    email: user.email,
    mandantId: mitgliedschaft.mandantId,
    mandant: mitgliedschaft.mandant,
    sprache: resolveLocale({ userLocale: user.sprache, tenantLocale: mitgliedschaft.mandant.sprache }),
    role: mitgliedschaft.rolle,
    mitreisenderId,
    personentyp,
    gruppeId,
    permissions,
  }
}
