import type { NearbyPlaceResult } from '@/app/api/places/nearby/route'
import { abstandM, type Halt, type Punkt } from '@/lib/halt-erkennung'

/** Automatisch nur vorschlagen, wenn ein passender Ort so nah am Halt liegt (Stau filtern). */
export const RAST_VORSCHLAG_MAX_ORT_M = 300
/** Im Umkreis eines erledigten oder schon gespeicherten Rastplatzes nicht erneut fragen. */
export const RAST_VORSCHLAG_ERLEDIGT_M = 500
const ERLEDIGT_GILT_MS = 6 * 60 * 60 * 1000
const ERLEDIGT_KEY = 'campcheck.rast-erledigt'
/** Serverseitig ist eine Suche je 30 s erlaubt. */
export const RAST_SUCHE_WARTEZEIT_MS = 31_000

/** Warum (k)ein Vorschlag erscheint – Texte: messages/de.json → standort.diagnose.grund */
export type RastGrund =
  | 'modulAus'
  | 'keinRecht'
  | 'keinReisetag'
  | 'gpsAus'
  | 'verweigert'
  | 'wartetAufGps'
  | 'zuUngenau'
  | 'inBewegung'
  | 'nichtAnStrecke'
  | 'schonGespeichert'
  | 'schonErledigt'
  | 'sucht'
  | 'sucheFehlgeschlagen'
  | 'keinOrt'
  | 'vorschlag'

export type RastSuche =
  | { status: 'sucht' }
  | { status: 'fehler' }
  | { status: 'fertig'; orte: NearbyPlaceResult[] }

export type RastLage = {
  modulAn: boolean
  darfSpeichern: boolean
  reisetag: boolean
  gpsAn: boolean
  verweigert: boolean
  position: Punkt | null
  /** Es kamen Messungen, aber keine war genau genug */
  zuUngenau: boolean
  halt: Halt | null
  anStrecke: boolean
  gespeicherte: Punkt[]
  erledigte: Punkt[]
}

/** Gründe, die ohne Ortssuche feststehen; null = Suche lohnt sich. */
export function grundGegenSuche(l: RastLage): RastGrund | null {
  if (!l.modulAn) return 'modulAus'
  if (!l.darfSpeichern) return 'keinRecht'
  if (!l.gpsAn) return l.reisetag ? 'gpsAus' : 'keinReisetag'
  if (l.verweigert) return 'verweigert'
  if (!l.position) return l.zuUngenau ? 'zuUngenau' : 'wartetAufGps'
  if (!l.halt?.bestaetigt) return 'inBewegung'
  if (!l.reisetag) return 'keinReisetag'
  if (!l.anStrecke) return 'nichtAnStrecke'
  const halt = l.halt
  const nah = (p: Punkt) => abstandM(p, halt) <= RAST_VORSCHLAG_ERLEDIGT_M
  if (l.erledigte.some(nah)) return 'schonErledigt'
  if (l.gespeicherte.some((p) => abstandM(p, halt) <= RAST_VORSCHLAG_MAX_ORT_M)) return 'schonGespeichert'
  return null
}

/** Ergebnis der Ortssuche bewerten. */
export function grundNachSuche(halt: Punkt, suche: RastSuche | null): RastGrund {
  if (!suche || suche.status === 'sucht') return 'sucht'
  if (suche.status === 'fehler') return 'sucheFehlgeschlagen'
  return suche.orte.some((o) => abstandM(o, halt) <= RAST_VORSCHLAG_MAX_ORT_M) ? 'vorschlag' : 'keinOrt'
}

type Erledigt = Punkt & { t: number }

/** Je Halt nur einmal fragen – gilt bis zum Schließen der App, höchstens 6 Stunden. */
export function leseErledigte(jetzt = Date.now()): Erledigt[] {
  try {
    const roh: unknown = JSON.parse(sessionStorage.getItem(ERLEDIGT_KEY) ?? '[]')
    if (!Array.isArray(roh)) return []
    return (roh as Erledigt[]).filter((e) => typeof e?.t === 'number' && jetzt - e.t < ERLEDIGT_GILT_MS)
  } catch {
    return []
  }
}

export function merkeErledigt(ort: Punkt, jetzt = Date.now()): Erledigt[] {
  const liste = [...leseErledigte(jetzt), { lat: ort.lat, lng: ort.lng, t: jetzt }]
  try {
    sessionStorage.setItem(ERLEDIGT_KEY, JSON.stringify(liste))
  } catch {
    /* Speicher gesperrt: gilt dann nur im Arbeitsspeicher */
  }
  return liste
}
