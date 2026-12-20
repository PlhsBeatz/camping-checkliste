import { NextRequest, NextResponse } from 'next/server'
import { modulPlattformVerfuegbar } from '@/lib/module'
import { getSession, clearAuthCookie, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import { userTokenVersion } from '@/lib/db/token-version'
import { canAccessSystemSettings, canManageStammdaten } from '@/lib/faehigkeiten'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisenderStammdaten } from '@/lib/db/mitreisende'
import { getMitreisendeBerechtigungen } from '@/lib/db/users'
import { getBenutzerMitMitgliedschaft, listEigeneMitgliedschaften } from '@/lib/db/mitgliedschaften'
import { logger } from '@/lib/logger'

export async function GET(request: NextRequest) {
  try {
    const session = await getSession(request)
    if (!session) {
      return NextResponse.json({ success: false, code: 'unauthorized', user: null }, { status: 401 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    // Rolle und Mitreisender aus der Mitgliedschaft im aktiven Team (#402)
    const user = await getBenutzerMitMitgliedschaft(db, session.id, session.mandantId)
    if (!user || userTokenVersion(user) !== session.tokenVersion) {
      return clearAuthCookie(NextResponse.json({ success: false, code: 'unauthorized', user: null }, { status: 401 }))
    }
    const mitglied = user.mitgliedschaft
    if (!mitglied) {
      return NextResponse.json(
        // Betreiber ohne eigenes Team kann trotzdem in den Betriebsbereich (#410)
        { success: false, user: null, code: 'no_membership', ist_betreiber: !!user.ist_betreiber },
        { status: 403 }
      )
    }
    const akteur = { role: mitglied.rolle }
    const mitreisenderId = mitglied.mitreisenderId

    let permissions: string[] = []
    let personentyp: 'erwachsen' | 'kind' | null = null
    let gruppe_id: string | null = null

    // Alle Teams des Benutzers für den Teamwechsler (#405)
    const teams = await listEigeneMitgliedschaften(db, user.id)

    if (mitreisenderId) {
      permissions = await getMitreisendeBerechtigungen(db, mitglied.mandantId, mitreisenderId)
      const stamm = await getMitreisenderStammdaten(db, mitglied.mandantId, mitreisenderId)
      if (stamm) {
        personentyp = stamm.personentyp
        gruppe_id = stamm.gruppe_id
      }
    }

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        role: mitglied.rolle,
        mitreisender_id: mitreisenderId,
        mandant: {
          id: mitglied.mandant.id,
          name: mitglied.mandant.name,
          status: mitglied.mandant.status,
        },
        teams: teams.map((t) => ({ id: t.mandantId, name: t.name, status: t.status, rolle: t.rolle })),
        personentyp,
        gruppe_id,
        permissions,
        must_change_password: !!(user as { must_change_password?: number }).must_change_password,
        ist_betreiber: !!user.ist_betreiber,
        // Wirksame Module des aktiven Teams (#255): eingeschaltet, nicht gesperrt, plattformweit verfügbar
        module: (mitglied.mandant.module ?? []).filter((m) =>
          modulPlattformVerfuegbar(m, process.env as Record<string, unknown>)
        ),
        // Starter-Ausrüstung anbieten (#256) – nur wer Stammdaten pflegen darf
        onboarding_offen: !!mitglied.mandant.onboardingOffen && canManageStammdaten(akteur),
        // Alt-Felder für ältere Clients – neue Clients prüfen Fähigkeiten selbst
        is_system_admin: canAccessSystemSettings(akteur),
        is_admin: canManageStammdaten(akteur),
      },
    })
    // Team aus dem JWT nicht (mehr) Mitglied oder Alt-Token ohne Team: aktives Team festschreiben
    if (session.mandantId !== mitglied.mandantId) {
      const token = await createToken(
        { id: user.id, email: user.email, mandantId: mitglied.mandantId },
        session.tokenVersion
      )
      response.cookies.set(COOKIE_NAME, token, getAuthCookieOptions())
    }
    return response
  } catch (error) {
    logger.error('Me error', error, { route: '/api/auth/me' })
    return NextResponse.json({ success: false, code: 'internal', user: null }, { status: 500 })
  }
}
