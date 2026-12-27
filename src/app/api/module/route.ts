import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth } from '@/lib/api-handler'
import { requireFaehigkeit } from '@/lib/api-auth'
import { canManageModule } from '@/lib/faehigkeiten'
import { ladeModulStand, setzeModulAktiv } from '@/lib/db/module'
import { MODULE, modulPlattformVerfuegbar } from '@/lib/module'

const requireManageModule = requireFaehigkeit(canManageModule, 'Keine Berechtigung (Inhaber erforderlich)')

/** Module des aktiven Teams (#255): Stand, Sperren des Betreibers, Kontingent und Nutzung */
export const GET = withAuth(
  async ({ db, env, tenant }) => {
    const data = await ladeModulStand(db, tenant.id, { ...process.env, ...(env as unknown as Record<string, unknown>) })
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/module', permission: requireManageModule }
)

const putSchema = z.object({ modul: z.enum(MODULE), aktiv: z.boolean() })

/** Modul ein-/ausschalten – vom Betreiber gesperrte und nicht eingerichtete Module bleiben aus */
export const PUT = withAuth(
  async ({ db, env, body, tenant }) => {
    const plattform = { ...process.env, ...(env as unknown as Record<string, unknown>) }
    if (body.aktiv && !modulPlattformVerfuegbar(body.modul, plattform)) {
      throw new ApiError(409, 'conflict', 'Dieses Modul ist auf dieser Installation nicht eingerichtet')
    }
    if (!(await setzeModulAktiv(db, tenant.id, body.modul, body.aktiv))) {
      throw new ApiError(409, 'conflict', 'Dieses Modul ist vom Betreiber gesperrt')
    }
    // Neuer Stand zurück – der Client übernimmt ihn direkt (fetchApiData erwartet `data`)
    const data = await ladeModulStand(db, tenant.id, plattform)
    return NextResponse.json({ success: true, data })
  },
  { route: 'PUT /api/module', schema: putSchema, permission: requireManageModule }
)
