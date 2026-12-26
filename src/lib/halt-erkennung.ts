import { haversineDistanceKm } from '@/lib/routes'

/**
 * Halt-Erkennung aus GPS-Messungen (#215) – reine Logik ohne React und Browser-API.
 *
 * Handys liefern selten saubere Werte: erste Position aus dem Mobilfunknetz (oft 1 km daneben),
 * Sprünge im Gebäude, im Stand oft gar kein Tempo, und nach dem Hintergrund eine veraltete Position.
 * Deshalb zählen nur ausreichend genaue Messungen, entschieden wird über Mediane, und ein erkannter
 * Halt endet erst nach mehreren Messungen außerhalb – nicht beim ersten Ausreißer.
 */

export type Punkt = { lat: number; lng: number }

export type Messung = Punkt & {
  /** Zeitpunkt in ms */
  t: number
  /** Genauigkeit in m; null = nicht gemeldet */
  genauigkeitM: number | null
  /** Tempo in m/s; null = nicht gemeldet (viele Geräte im Stand) */
  tempo: number | null
}

export type Halt = Punkt & {
  /** Zeitpunkt der Erkennung – zugleich Kennung des Halts */
  seit: number
  /** Nach einer Pause (App im Hintergrund) erst wieder gültig, wenn eine neue Messung ihn bestätigt */
  bestaetigt: boolean
}

export type HaltZustand = {
  /** Brauchbare Messungen des Fensters, älteste zuerst */
  messungen: Messung[]
  halt: Halt | null
  /** Aufeinanderfolgende Messungen außerhalb des Halts */
  ausserhalb: number
}

export const LEERER_HALT_ZUSTAND: HaltZustand = { messungen: [], halt: null, ausserhalb: 0 }

/** Ungenauere Messungen (Mobilfunk-Ortung, Gebäude) zählen nicht. */
export const HALT_MAX_UNGENAUIGKEIT_M = 150
const FENSTER_MS = 40_000
/** Dichte Messungen (etwa eine je Sekunde): so lange muss das Handy stehen */
const DICHT_FENSTER_MS = 12_000
const DICHT_MIN_DAUER_MS = 6_000
const DICHT_MIN_ANZAHL = 3
/** Seltene Messungen (Gebäude, iPhone im Stand): so lange ohne Bewegung */
const SELTEN_MIN_DAUER_MS = 15_000
/** m/s – auch Gehen auf dem Rastplatz gilt als Halt */
const MAX_TEMPO_STAND = 1.8
/** m/s ohne gemeldetes Tempo: aus Positionen geschätzt, enthält also das GPS-Rauschen */
const MAX_TEMPO_STAND_GESCHAETZT = 5
const FAHR_TEMPO = 5
const HALT_RADIUS_M = 150
const AUSSERHALB_BIS_ENDE = 3

export function abstandM(a: Punkt, b: Punkt): number {
  return haversineDistanceKm({ lat1: a.lat, lng1: a.lng, lat2: b.lat, lng2: b.lng }) * 1000
}

function median(werte: number[]): number {
  const s = [...werte].sort((a, b) => a - b)
  return s[s.length >> 1] ?? 0
}

function mitte(messungen: Messung[]): Punkt {
  return { lat: median(messungen.map((m) => m.lat)), lng: median(messungen.map((m) => m.lng)) }
}

export function istBrauchbar(m: Messung): boolean {
  return m.genauigkeitM == null || m.genauigkeitM <= HALT_MAX_UNGENAUIGKEIT_M
}

function streuungErlaubtM(m: Messung): number {
  return Math.max(80, 1.5 * (m.genauigkeitM ?? 0))
}

/** Steht das Handy laut dichter Messreihe? Liefert den Ort oder null. */
function haltAusDichtenMessungen(messungen: Messung[]): Punkt | null {
  const letzte = messungen[messungen.length - 1]
  if (!letzte) return null
  const fenster = messungen.filter((m) => m.t > letzte.t - DICHT_FENSTER_MS)
  const erste = fenster[0]!
  const dauer = letzte.t - erste.t
  if (fenster.length < DICHT_MIN_ANZAHL || dauer < DICHT_MIN_DAUER_MS) return null

  const tempi = fenster.map((m) => m.tempo).filter((s): s is number => s != null && !Number.isNaN(s))
  if (tempi.length >= fenster.length / 2) {
    if (median(tempi) >= MAX_TEMPO_STAND) return null
  } else {
    const h = fenster.length >> 1
    const weg = abstandM(mitte(fenster.slice(0, h)), mitte(fenster.slice(h)))
    if (weg / (dauer / 2000) >= MAX_TEMPO_STAND_GESCHAETZT) return null
  }
  const ort = mitte(fenster.slice(-5))
  return abstandM(letzte, ort) < streuungErlaubtM(letzte) ? ort : null
}

/** Wenige Messungen, aber alle am selben Ort (oder nur eine und seither Stille)? */
function haltAusSeltenenMessungen(messungen: Messung[], jetzt: number): Punkt | null {
  const erste = messungen[0]
  if (!erste || jetzt - erste.t < SELTEN_MIN_DAUER_MS) return null
  if (messungen.some((m) => (m.tempo ?? 0) >= MAX_TEMPO_STAND)) return null
  const ort = mitte(messungen)
  return messungen.every((m) => abstandM(m, ort) < streuungErlaubtM(m)) ? ort : null
}

function mitHalt(z: HaltZustand, ort: Punkt | null, jetzt: number): HaltZustand {
  if (!ort) return z
  return { ...z, halt: { ...ort, seit: jetzt, bestaetigt: true }, ausserhalb: 0 }
}

/** Neue GPS-Messung verarbeiten. */
export function verarbeiteMessung(z: HaltZustand, m: Messung): HaltZustand {
  if (!istBrauchbar(m)) return z

  const { halt } = z
  if (halt) {
    const fern =
      abstandM(m, halt) > Math.max(HALT_RADIUS_M, 2 * (m.genauigkeitM ?? 0)) ||
      (m.tempo != null && m.tempo > FAHR_TEMPO)
    if (!fern) {
      return { messungen: [m], halt: halt.bestaetigt ? halt : { ...halt, bestaetigt: true }, ausserhalb: 0 }
    }
    // Nach einer Pause genügt eine Messung: Das Auto ist inzwischen woanders
    const ausserhalb = z.ausserhalb + 1
    if (halt.bestaetigt && ausserhalb < AUSSERHALB_BIS_ENDE) return { ...z, ausserhalb }
    return { messungen: [m], halt: null, ausserhalb: 0 }
  }

  const messungen = [...z.messungen.filter((x) => x.t > m.t - FENSTER_MS), m]
  const naechster = { ...z, messungen }
  return mitHalt(
    naechster,
    haltAusDichtenMessungen(messungen) ?? haltAusSeltenenMessungen(messungen, m.t),
    m.t
  )
}

/** Regelmäßig aufrufen: Manche Geräte melden im Stand nichts mehr. */
export function pruefeStille(z: HaltZustand, jetzt: number): HaltZustand {
  if (z.halt || z.messungen.length === 0) return z
  return mitHalt(z, haltAusSeltenenMessungen(z.messungen, jetzt), jetzt)
}

/** App war im Hintergrund: alte Messungen verwerfen, Halt erst nach neuer Messung wieder zeigen. */
export function nachPause(z: HaltZustand): HaltZustand {
  return {
    messungen: [],
    halt: z.halt ? { ...z.halt, bestaetigt: false } : null,
    ausserhalb: 0,
  }
}
