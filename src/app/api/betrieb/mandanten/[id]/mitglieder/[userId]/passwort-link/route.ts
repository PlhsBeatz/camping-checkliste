import { NextResponse } from 'next/server'
import { ApiError, withAuth } from '@/lib/api-handler'
import { erstellePasswortLink } from '@/lib/betrieb/passwort-link'
import type { MailUmgebung } from '@/lib/mail/mail-transport'

/** Betriebsbereich (#535): Link zum Zurücksetzen des Passworts für ein Mitglied auslösen */
export const POST = withAuth<{ id: string; userId: string }>(
  async ({ db, params, betreiber }) => {
    const env = process.env as unknown as MailUmgebung
    const data = await erstellePasswortLink(db, env, betreiber, params.id, params.userId)
    if (!data) throw new ApiError(404, 'not_found', 'Mitglied nicht gefunden')
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } })
  },
  { route: 'POST /api/betrieb/mandanten/[id]/mitglieder/[userId]/passwort-link', operator: true }
)
