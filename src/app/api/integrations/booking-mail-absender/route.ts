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
import type { CloudflareEnv } from '@/lib/db/client'
import {
  buchungsmailAdresse,
  erneuereBuchungsmailToken,
  ladeOderErzeugeBuchungsmailToken,
} from '@/lib/buchungsmail-adresse'

const schema = z.object({ absender: z.array(zText(254)).max(MAX_ERLAUBTE_ABSENDER) })

/** Regeln, Zähler und Import-Adresse des aktiven Teams (#403, #409) */
async function zustand(db: D1Database, env: CloudflareEnv | undefined, mandantId: string) {
  const [absender, konten, verworfen, token] = await Promise.all([
    ladeErlaubteAbsender(db, mandantId),
    ladeKontoAbsender(db, mandantId),
    ladeVerworfeneBuchungsmails(db, mandantId),
    ladeOderErzeugeBuchungsmailToken(db, mandantId),
  ])
  // Ohne konfigurierte Basisadresse (z. B. Staging ohne Email Routing) keine Adresse anzeigen
  const adresse = token ? buchungsmailAdresse(env?.BUCHUNGSMAIL_ADRESSE ?? process.env.BUCHUNGSMAIL_ADRESSE, token) : null
  return { absender, konten, verworfen, adresse }
}

/** Absenderregeln des Buchungsmail-Imports (#353): Konto-Adressen (fest) + zusätzliche Liste */
export const GET = withAuth(
  async ({ db, env, tenant }) => NextResponse.json({ success: true, data: await zustand(db, env, tenant.id) }),
  { route: 'GET /api/integrations/booking-mail-absender', permission: requireManageIntegrations }
)

export const PUT = withAuth(
  async ({ db, env, body, tenant }) => {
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
    await setAppEinstellung(db, tenant.id, APP_EINSTELLUNG.buchungsmailErlaubteAbsender, absender)
    return NextResponse.json({ success: true, data: await zustand(db, env, tenant.id) })
  },
  { route: 'PUT /api/integrations/booking-mail-absender', permission: requireManageIntegrations, schema }
)

/** Neue Import-Adresse (#409) – die bisherige nimmt danach keine Mails mehr an */
export const POST = withAuth(
  async ({ db, env, tenant }) => {
    await erneuereBuchungsmailToken(db, tenant.id)
    return NextResponse.json({ success: true, data: await zustand(db, env, tenant.id) })
  },
  { route: 'POST /api/integrations/booking-mail-absender', permission: requireManageIntegrations }
)

/** Zähler verworfener Mails zurücksetzen */
export const DELETE = withAuth(
  async ({ db, env, tenant }) => {
    await deleteAppEinstellung(db, tenant.id, APP_EINSTELLUNG.buchungsmailVerworfen)
    return NextResponse.json({ success: true, data: await zustand(db, env, tenant.id) })
  },
  { route: 'DELETE /api/integrations/booking-mail-absender', permission: requireManageIntegrations }
)
