import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth } from '@/lib/api-handler'
import { ladeMandant } from '@/lib/betrieb/mandanten'
import { protokollAnweisung } from '@/lib/betrieb/protokoll'
import { kontingentAnweisung, ladeModulStand, modulSperreAnweisung } from '@/lib/db/module'
import { MODUL_FREMD_API, MODULE } from '@/lib/module'

const plattformEnv = (env: unknown) => ({ ...process.env, ...(env as Record<string, unknown>) })

/** Betriebsbereich (#255): Module eines Teams mit Sperre, Kontingent und Nutzung des Monats */
export const GET = withAuth<{ id: string }>(
  async ({ db, env, params }) => {
    if (!(await ladeMandant(db, params.id))) throw new ApiError(404, 'not_found', 'Team nicht gefunden')
    return NextResponse.json({ success: true, data: await ladeModulStand(db, params.id, plattformEnv(env)) })
  },
  { route: 'GET /api/betrieb/mandanten/[id]/module', operator: true }
)

const grenze = z.number().int().min(0).max(1_000_000_000).nullable()
const putSchema = z.object({
  module: z
    .array(
      z.object({
        modul: z.enum(MODULE),
        gesperrt: z.boolean(),
        kontingent: z.object({ aufrufe: grenze, kostenMikroUsd: grenze }).optional(),
      })
    )
    .min(1)
    .max(MODULE.length),
})

/** Sperren und Kontingente setzen – eine Protokollzeile mit den Änderungen */
export const PUT = withAuth<{ id: string }, typeof putSchema>(
  async ({ db, env, body, params, betreiber }) => {
    if (!(await ladeMandant(db, params.id))) throw new ApiError(404, 'not_found', 'Team nicht gefunden')
    const vorher = new Map((await ladeModulStand(db, params.id, plattformEnv(env))).map((m) => [m.modul, m]))
    const anweisungen = []
    const aenderungen: Record<string, unknown> = {}
    for (const m of body.module) {
      const alt = vorher.get(m.modul)
      if (alt && alt.gesperrt !== m.gesperrt) {
        anweisungen.push(modulSperreAnweisung(db, params.id, m.modul, m.gesperrt))
        aenderungen[m.modul] = { ...(aenderungen[m.modul] as object), gesperrt: m.gesperrt }
      }
      if (m.kontingent && MODUL_FREMD_API[m.modul]) {
        const a = alt?.kontingent
        if (a?.aufrufe !== m.kontingent.aufrufe || a?.kostenMikroUsd !== m.kontingent.kostenMikroUsd) {
          anweisungen.push(kontingentAnweisung(db, params.id, m.modul, m.kontingent))
          aenderungen[m.modul] = { ...(aenderungen[m.modul] as object), kontingent: m.kontingent }
        }
      }
    }
    if (anweisungen.length > 0) {
      await db.batch([...anweisungen, protokollAnweisung(db, betreiber, 'module_geaendert', params.id, aenderungen)])
    }
    return NextResponse.json({ success: true, data: await ladeModulStand(db, params.id, plattformEnv(env)) })
  },
  { route: 'PUT /api/betrieb/mandanten/[id]/module', operator: true, schema: putSchema }
)
