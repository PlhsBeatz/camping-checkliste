import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { D1Database } from '@cloudflare/workers-types'
import { ApiError, withAuth, zText } from '@/lib/api-handler'
import { requireManageIntegrations } from '@/lib/api-auth'
import {
  MAX_ERLAUBTE_ABSENDER,
  ladeErlaubteAbsender,
  ladeKontoAbsender,
  ladeVerworfeneBuchungsmails,
  normalizeAbsenderEintrag,
} from '@/lib/booking-email-absender'
import { APP_EINSTELLUNG, deleteAppEinstellung, setAppEinstellung } from '@/lib/db/app-einstellungen'

const schema = z.object({ absender: z.array(zText(254)).max(MAX_ERLAUBTE_ABSENDER) })

async function zustand(db: D1Database) {
  const [absender, konten, verworfen] = await Promise.all([
    ladeErlaubteAbsender(db),
    ladeKontoAbsender(db),
    ladeVerworfeneBuchungsmails(db),
  ])
  return { absender, konten, verworfen }
}

/** Absenderregeln des Buchungsmail-Imports (#353): Konto-Adressen (fest) + zusätzliche Liste */
export const GET = withAuth(
  async ({ db }) => NextResponse.json({ success: true, data: await zustand(db) }),
  { route: 'GET /api/integrations/booking-mail-absender', permission: requireManageIntegrations }
)

export const PUT = withAuth(
  async ({ db, body }) => {
    const absender: string[] = []
    const fields: { path: string; message: string }[] = []
    body.absender.forEach((roh, i) => {
      if (!roh) return
      const n = normalizeAbsenderEintrag(roh)
      if (!n) fields.push({ path: `absender.${i}`, message: `Ungültiger Absender: ${roh}` })
      else if (!absender.includes(n)) absender.push(n)
    })
    if (fields.length > 0) {
      throw new ApiError(400, 'validation', fields.map((f) => f.message).join(', '), fields)
    }
    await setAppEinstellung(db, APP_EINSTELLUNG.buchungsmailErlaubteAbsender, absender)
    return NextResponse.json({ success: true, data: await zustand(db) })
  },
  { route: 'PUT /api/integrations/booking-mail-absender', permission: requireManageIntegrations, schema }
)

/** Zähler verworfener Mails zurücksetzen */
export const DELETE = withAuth(
  async ({ db }) => {
    await deleteAppEinstellung(db, APP_EINSTELLUNG.buchungsmailVerworfen)
    return NextResponse.json({ success: true, data: await zustand(db) })
  },
  { route: 'DELETE /api/integrations/booking-mail-absender', permission: requireManageIntegrations }
)
