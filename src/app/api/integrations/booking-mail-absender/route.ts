import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zText } from '@/lib/api-handler'
import { requireManageIntegrations } from '@/lib/api-auth'
import {
  MAX_ERLAUBTE_ABSENDER,
  ladeErlaubteAbsender,
  normalizeAbsenderEintrag,
} from '@/lib/booking-email-absender'
import { APP_EINSTELLUNG, setAppEinstellung } from '@/lib/db/app-einstellungen'

const schema = z.object({ absender: z.array(zText(254)).max(MAX_ERLAUBTE_ABSENDER) })

/** Erlaubte Absender des Buchungsmail-Imports (#353) */
export const GET = withAuth(
  async ({ db }) => {
    const absender = await ladeErlaubteAbsender(db)
    return NextResponse.json({ success: true, data: { absender } })
  },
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
    return NextResponse.json({ success: true, data: { absender } })
  },
  { route: 'PUT /api/integrations/booking-mail-absender', permission: requireManageIntegrations, schema }
)
