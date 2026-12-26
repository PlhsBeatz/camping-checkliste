import { offlineDb } from '@/lib/offline-db'
import type { Punkt } from '@/lib/halt-erkennung'
import {
  ohneHeimatort,
  PROTOKOLL_TAGE,
  type ProtokollEintrag,
  type ProtokollEreignis,
} from '@/lib/reise-protokoll'

/** Lokaler Speicher des Reiseprotokolls (IndexedDB, je Nutzer und Team) */

const AUS_KEY = 'campcheck.reise-protokoll'
/** Gesammelt schreiben: GPS meldet etwa jede Sekunde */
const SCHREIB_ABSTAND_MS = 5000

let laeuft = false
let heimat: Punkt | null = null
let puffer: ProtokollEintrag[] = []
let timer: ReturnType<typeof setTimeout> | undefined

export function protokollAn(): boolean {
  try {
    return localStorage.getItem(AUS_KEY) !== 'aus'
  } catch {
    return true
  }
}

export function setzeProtokollAn(an: boolean): void {
  try {
    if (an) localStorage.removeItem(AUS_KEY)
    else localStorage.setItem(AUS_KEY, 'aus')
  } catch {
    /* Speicher gesperrt: Einstellung gilt dann nicht dauerhaft */
  }
}

/** Aufzeichnen nur an Reisetagen; der Heimatort wird gebraucht, um Orte dort wegzulassen */
export function steuereProtokoll(neu: { laeuft: boolean; heimat: Punkt | null }): void {
  laeuft = neu.laeuft
  heimat = neu.heimat
}

export async function schreibePuffer(): Promise<void> {
  clearTimeout(timer)
  timer = undefined
  if (puffer.length === 0) return
  const stapel = puffer
  puffer = []
  try {
    await offlineDb.reiseProtokoll.bulkAdd(stapel)
  } catch {
    /* Speicher voll oder gesperrt: Das Protokoll darf die App nie stören */
  }
}

/** @param immer auch außerhalb der Aufzeichnung (Markierung an einem nicht erkannten Reisetag) */
export function protokolliere(ereignis: ProtokollEreignis, immer = false): void {
  if (!protokollAn() || (!laeuft && !immer)) return
  puffer.push({ t: Date.now(), online: navigator.onLine, ...ohneHeimatort(ereignis, heimat) })
  if (timer === undefined) timer = setTimeout(() => void schreibePuffer(), SCHREIB_ABSTAND_MS)
}

export async function protokollUmfang(): Promise<{ anzahl: number; seit: number | null }> {
  const [anzahl, erster] = await Promise.all([
    offlineDb.reiseProtokoll.count(),
    offlineDb.reiseProtokoll.orderBy('t').first(),
  ])
  return { anzahl, seit: erster?.t ?? null }
}

export async function leseProtokoll(): Promise<ProtokollEintrag[]> {
  await schreibePuffer()
  return offlineDb.reiseProtokoll.orderBy('t').toArray()
}

export async function loescheProtokoll(): Promise<void> {
  clearTimeout(timer)
  timer = undefined
  puffer = []
  await offlineDb.reiseProtokoll.clear()
}

export async function raeumeProtokollAuf(jetzt = Date.now()): Promise<void> {
  await offlineDb.reiseProtokoll.where('t').below(jetzt - PROTOKOLL_TAGE * 24 * 60 * 60 * 1000).delete()
}
