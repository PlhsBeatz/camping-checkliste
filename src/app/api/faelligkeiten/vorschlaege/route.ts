import { NextResponse } from 'next/server'
import { z } from 'zod'
import { APP_EINSTELLUNG, setAppEinstellung } from '@/lib/db/app-einstellungen'
import { requireWriteWartung } from '@/lib/api-auth'
import { withAuth, zIdList } from '@/lib/api-handler'

const ausblendenSchema = z.object({ ausgeblendet: zIdList(500) })

/** Merkt sich je Team, welche Vorschläge nicht mehr erscheinen sollen. */
export const PUT = withAuth(
  async ({ db, body, tenant }) => {
    const ausgeblendet = [...new Set(body.ausgeblendet)]
    await setAppEinstellung(db, tenant.id, APP_EINSTELLUNG.wartungVorschlaegeAusgeblendet, ausgeblendet)
    return NextResponse.json({ success: true, data: ausgeblendet })
  },
  {
    modul: 'wartung',
    route: 'PUT /api/faelligkeiten/vorschlaege',
    schema: ausblendenSchema,
    permission: requireWriteWartung,
  }
)
