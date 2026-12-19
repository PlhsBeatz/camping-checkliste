/**
 * Nutzung der Module mit Fremd-API je Team und Monat, mit Kontingenten – Übersicht im Betriebsbereich
 * (#255). Nur Zähler und Kosten, keine Inhalte eines Teams.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { MODUL_FREMD_API, modulFuerNutzung, type Modul } from '@/lib/module'

export interface BetriebNutzungZeile {
  mandantId: string
  name: string
  modul: Modul
  aufrufe: number
  kostenMikroUsd: number
  limitAufrufe: number | null
  limitKostenMikroUsd: number | null
}

export async function ladeNutzungAllerTeams(db: D1Database, monat: string): Promise<BetriebNutzungZeile[]> {
  const [nutzung, kontingente] = await db.batch([
    db
      .prepare(
        `SELECT n.mandant_id, m.name, n.modul, SUM(n.aufrufe) AS aufrufe, SUM(n.kosten_mikro_usd) AS kosten
         FROM api_nutzung n JOIN mandanten m ON m.id = n.mandant_id
         WHERE n.monat = ? GROUP BY n.mandant_id, n.modul`
      )
      .bind(monat),
    db.prepare(
      `SELECT k.mandant_id, m.name, k.modul, k.monat_limit_aufrufe, k.monat_limit_kosten_mikro_usd
       FROM api_kontingente k JOIN mandanten m ON m.id = k.mandant_id`
    ),
  ])
  const zeilen = new Map<string, BetriebNutzungZeile>()
  const zeile = (mandantId: string, name: string, modul: Modul) => {
    const key = `${mandantId}|${modul}`
    let z = zeilen.get(key)
    if (!z) {
      z = { mandantId, name, modul, aufrufe: 0, kostenMikroUsd: 0, limitAufrufe: null, limitKostenMikroUsd: null }
      zeilen.set(key, z)
    }
    return z
  }
  for (const r of (nutzung?.results ?? []) as Array<{ mandant_id: string; name: string; modul: string; aufrufe: number; kosten: number }>) {
    const modul = modulFuerNutzung(r.modul)
    if (!modul) continue
    const z = zeile(r.mandant_id, r.name, modul)
    z.aufrufe += Number(r.aufrufe ?? 0)
    z.kostenMikroUsd += Number(r.kosten ?? 0)
  }
  for (const r of (kontingente?.results ?? []) as Array<{
    mandant_id: string
    name: string
    modul: string
    monat_limit_aufrufe: number | null
    monat_limit_kosten_mikro_usd: number | null
  }>) {
    if (!(r.modul in MODUL_FREMD_API)) continue
    const z = zeile(r.mandant_id, r.name, r.modul as Modul)
    z.limitAufrufe = r.monat_limit_aufrufe
    z.limitKostenMikroUsd = r.monat_limit_kosten_mikro_usd
  }
  return [...zeilen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.modul.localeCompare(b.modul))
}
