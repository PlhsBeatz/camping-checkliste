import { NextResponse } from 'next/server'
import { z } from 'zod'
import { todayInAppTimezone } from '@/lib/app-timezone'
import { capSnoozeUntil } from '@/lib/attention-snooze'
import { upsertAttentionSnooze } from '@/lib/db/attention'
import { erinnerungZuruecksetzen, getFaelligkeit } from '@/lib/db/wartung'
import { requireWriteWartung } from '@/lib/api-auth'
import { ApiError, withAuth, zDate } from '@/lib/api-handler'

const erinnernSchema = z.object({ ab: zDate })

/** „Später erinnern“: keine Meldung bis `ab`, der Termin selbst bleibt. Grenzen wie auf „Heute“. */
export const POST = withAuth<{ id: string }, typeof erinnernSchema>(
  async ({ db, body, params, tenant }) => {
    const termin = await getFaelligkeit(db, tenant.id, params.id)
    if (!termin) throw new ApiError(404, 'not_found', 'Nicht gefunden')

    const grenze = capSnoozeUntil({
      todayYmd: todayInAppTimezone(),
      requestedUntilYmd: body.ab,
      dueYmd: termin.naechste_faelligkeit,
      sicherheitsrelevant: termin.sicherheitsrelevant,
    })
    if (!grenze.allowed) throw new ApiError(400, 'validation', 'So spät können wir nicht erinnern')

    await upsertAttentionSnooze(db, tenant.id, `wartung:${termin.id}`, grenze.untilYmd)
    await erinnerungZuruecksetzen(db, tenant.id, termin.id)
    return NextResponse.json({ success: true, data: { ab: grenze.untilYmd } })
  },
  {
    modul: 'wartung',
    route: 'POST /api/faelligkeiten/[id]/erinnern',
    schema: erinnernSchema,
    permission: requireWriteWartung,
  }
)
