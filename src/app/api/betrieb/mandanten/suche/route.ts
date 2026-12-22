import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth, zRequiredText } from '@/lib/api-handler'
import { sucheMandanten } from '@/lib/betrieb/mandanten'

const schema = z.object({ suche: zRequiredText(254) })

/**
 * Betriebsbereich (#502): Teams nach Name oder E-Mail-Adresse eines Mitglieds suchen.
 * Nur lesend, aber POST: E-Mail-Adressen sollen nicht in URLs und damit in Logs landen.
 */
export const POST = withAuth(
  async ({ db, body }) => NextResponse.json({ success: true, data: await sucheMandanten(db, body.suche) }),
  { route: 'POST /api/betrieb/mandanten/suche', operator: true, schema }
)
