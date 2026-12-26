import { describe, expect, it } from 'vitest'
import {
  abstandM,
  LEERER_HALT_ZUSTAND,
  nachPause,
  pruefeStille,
  verarbeiteMessung,
  type HaltZustand,
  type Messung,
  type Punkt,
} from '@/lib/halt-erkennung'

/**
 * Bewusst unsaubere Positionsdaten (#215): GPS-Fehler wandern, die erste Position kommt oft aus dem
 * Mobilfunknetz, im Gebäude springt sie. Fester Zufalls-Startwert je Lauf – Ergebnisse sind reproduzierbar.
 */
const ORT: Punkt = { lat: 52.3, lng: 8.9 }
const LAEUFE = 60
const DAUER_S = 120

function zufall(startwert: number) {
  let s = startwert >>> 0
  const r = () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { r, gauss: () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()) }
}
type Zufall = ReturnType<typeof zufall>

const verschiebe = (p: Punkt, x: number, y: number): Punkt => ({
  lat: p.lat + y / 111_320,
  lng: p.lng + x / (111_320 * Math.cos((p.lat * Math.PI) / 180)),
})

/** Fehler, der langsam wandert statt bei jeder Messung neu gewürfelt zu werden */
function wandern(z: Zufall, tau: number) {
  let x = z.gauss()
  let y = z.gauss()
  let letzte = 0
  return (t: number, sigma: number) => {
    const a = Math.exp(-(t - letzte) / tau)
    const b = Math.sqrt(1 - a * a)
    letzte = t
    x = x * a + z.gauss() * b
    y = y * a + z.gauss() * b
    return [x * sigma, y * sigma] as const
  }
}

type Weg = { ort: (t: number) => Punkt; tempo: (t: number) => number }
const STEHT: Weg = { ort: () => ORT, tempo: () => 0 }

const messung = (t: number, p: Punkt, genauigkeitM: number, tempo: number | null): Messung => ({
  ...p,
  t: t * 1000,
  genauigkeitM,
  tempo,
})

/** Freie Sicht: etwa eine Messung je Sekunde; viele Geräte melden im Stand kein Tempo */
function freieSicht(z: Zufall, weg: Weg, mitTempo: boolean): Messung[] {
  const drift = wandern(z, 20)
  const liste: Messung[] = []
  for (let t = 0.5 + z.r() * 2; t < DAUER_S; t += 0.9 + z.r() * 0.3) {
    const sigma = 6 + 25 * Math.exp(-t / 5)
    const [x, y] = drift(t, sigma)
    const v = weg.tempo(t)
    const tempo = mitTempo ? v + Math.abs(z.gauss()) * 0.25 : v > 1 ? v : null
    liste.push(messung(t, verschiebe(weg.ort(t), x, y), sigma * 1.5, tempo))
  }
  return liste
}

/** Kaltstart: 8–25 s nur Mobilfunk-Ortung mit 300–1500 m Fehler, dann GPS */
function kaltstart(z: Zufall, weg: Weg): Messung[] {
  const liste: Messung[] = []
  const gps = 8 + z.r() * 17
  const winkel = z.r() * 6.28
  const fehler = 300 + z.r() * 1200
  for (let t = 1 + z.r() * 2; t < gps; t += 4 + z.r() * 4) {
    const k = fehler * (0.6 + 0.4 * z.r())
    liste.push(messung(t, verschiebe(weg.ort(t), Math.cos(winkel) * k, Math.sin(winkel) * k), fehler * 1.3, null))
  }
  const drift = wandern(z, 15)
  for (let t = gps; t < DAUER_S; t += 0.9 + z.r() * 0.4) {
    const sigma = 7 + 45 * Math.exp(-(t - gps) / 8)
    const [x, y] = drift(t, sigma)
    liste.push(messung(t, verschiebe(weg.ort(t), x, y), sigma * 1.5, t - gps < 4 ? null : weg.tempo(t)))
  }
  return liste
}

/** In der Raststätte: seltene Messungen, 12 % WLAN-Sprünge um 100–350 m */
function imGebaeude(z: Zufall, weg: Weg): Messung[] {
  const drift = wandern(z, 40)
  const liste: Messung[] = []
  for (let t = 1 + z.r() * 4; t < DAUER_S; t += 2 - Math.log(1 - z.r()) * 5) {
    let [x, y]: readonly number[] = drift(t, 35)
    let genau = 30 + z.r() * 70
    if (z.r() < 0.12) {
      const w = z.r() * 6.28
      const k = 100 + z.r() * 250
      x = x! + Math.cos(w) * k
      y = y! + Math.sin(w) * k
      genau = 60 + z.r() * 340
    }
    liste.push(messung(t, verschiebe(weg.ort(t), x!, y!), genau, null))
  }
  return liste
}

/** Spielt Messungen samt Takt (alle 2,5 s) ab; liefert Erkennungszeit und Zahl der Abbrüche */
function abspielen(messungen: Messung[]) {
  let z: HaltZustand = LEERER_HALT_ZUSTAND
  let erkannt: number | null = null
  let ort: Punkt | null = null
  let abbrueche = 0
  const setze = (n: HaltZustand, t: number) => {
    if (z.halt && !n.halt) abbrueche++
    if (!z.halt && n.halt && erkannt == null) {
      erkannt = t
      ort = n.halt
    }
    z = n
  }
  let i = 0
  for (let t = 0; t <= DAUER_S; t += 0.5) {
    while (i < messungen.length && messungen[i]!.t <= t * 1000) {
      const m = messungen[i++]!
      setze(verarbeiteMessung(z, m), m.t / 1000)
    }
    if (t % 2.5 === 0) setze(pruefeStille(z, t * 1000), t)
  }
  return { erkannt: erkannt as number | null, ort: ort as Punkt | null, abbrueche }
}

function serie(quelle: (z: Zufall) => Messung[]) {
  const laeufe = Array.from({ length: LAEUFE }, (_, i) => abspielen(quelle(zufall(i * 7919 + 17))))
  const anteilBis = (s: number) => laeufe.filter((l) => l.erkannt != null && l.erkannt <= s).length / LAEUFE
  return { laeufe, anteilBis, abbrueche: laeufe.reduce((a, l) => a + l.abbrueche, 0) }
}

describe('Halt-Erkennung mit unsauberen Positionsdaten', () => {
  it.each([true, false])('freie Sicht (Tempo gemeldet: %s): meist nach 15 s, immer nach 20 s, ohne Flackern', (mitTempo) => {
    const s = serie((z) => freieSicht(z, STEHT, mitTempo))
    expect(s.anteilBis(15)).toBeGreaterThanOrEqual(0.95)
    expect(s.anteilBis(20)).toBe(1)
    expect(s.abbrueche).toBe(0)
    for (const l of s.laeufe) expect(abstandM(l.ort!, ORT)).toBeLessThan(80)
  })

  it('Kaltstart: grobe Mobilfunk-Ortung zählt nicht, spätestens nach 45 s erkannt', () => {
    const s = serie((z) => kaltstart(z, STEHT))
    expect(s.anteilBis(45)).toBe(1)
    expect(s.abbrueche).toBe(0)
    // nie am falschen Ort aus der Mobilfunk-Ortung (mindestens 180 m daneben)
    for (const l of s.laeufe) expect(abstandM(l.ort!, ORT)).toBeLessThan(170)
  })

  it('in der Raststätte trotz WLAN-Sprüngen meist innerhalb einer Minute', () => {
    const s = serie((z) => imGebaeude(z, STEHT))
    expect(s.anteilBis(60)).toBeGreaterThanOrEqual(0.7)
    expect(s.anteilBis(DAUER_S)).toBeGreaterThanOrEqual(0.9)
    expect(s.abbrueche).toBeLessThanOrEqual(LAEUFE * 0.1)
  })

  it('beim Ausrollen geöffnet: kein Halt vor dem Stehen, dann nach höchstens 15 s', () => {
    const weg: Weg = {
      ort: (t) => (t < 20 ? verschiebe(ORT, -0.35 * (20 - t) ** 2, 0) : ORT),
      tempo: (t) => (t < 20 ? 0.7 * (20 - t) : 0),
    }
    const s = serie((z) => freieSicht(z, weg, true))
    expect(s.anteilBis(15)).toBe(0)
    expect(s.anteilBis(35)).toBe(1)
  })

  it('zu Fuß über den Rastplatz gilt als Halt', () => {
    const weg: Weg = {
      ort: (t) => verschiebe(ORT, Math.min(150, 1.3 * t), 0),
      tempo: (t) => (t < 115 ? 1.3 : 0),
    }
    expect(serie((z) => freieSicht(z, weg, true)).anteilBis(15)).toBe(1)
  })

  it.each([true, false])('fließender Verkehr (Tempo gemeldet: %s) ist kein Halt', (mitTempo) => {
    const weg: Weg = { ort: (t) => verschiebe(ORT, 25 * t, 0), tempo: () => 25 }
    expect(serie((z) => freieSicht(z, weg, mitTempo)).anteilBis(DAUER_S)).toBe(0)
  })
})

describe('Halt-Zustand', () => {
  const steht = (von: number, bis: number, p = ORT, z = LEERER_HALT_ZUSTAND) => {
    for (let t = von; t <= bis; t++) z = verarbeiteMessung(z, messung(t, p, 10, null))
    return z
  }

  it('erkennt den Halt auch, wenn nach einer Messung nichts mehr kommt', () => {
    const z = verarbeiteMessung(LEERER_HALT_ZUSTAND, messung(1, ORT, 20, null))
    expect(pruefeStille(z, 10_000).halt).toBeNull()
    expect(pruefeStille(z, 17_000).halt).not.toBeNull()
  })

  it('einzelner Ausreißer beendet den Halt nicht, Weiterfahrt schon', () => {
    let z = steht(0, 10)
    expect(z.halt).not.toBeNull()
    z = verarbeiteMessung(z, messung(11, verschiebe(ORT, 400, 0), 50, null))
    z = verarbeiteMessung(z, messung(12, ORT, 10, null))
    expect(z.halt).not.toBeNull()
    for (let i = 0; i < 3; i++) z = verarbeiteMessung(z, messung(13 + i, verschiebe(ORT, 300 + i * 25, 0), 10, 25))
    expect(z.halt).toBeNull()
  })

  it('nach dem Hintergrund am selben Ort: derselbe Halt, sobald eine Messung ihn bestätigt', () => {
    const vorher = steht(0, 10)
    let z = nachPause(vorher)
    expect(z.halt?.bestaetigt).toBe(false)
    z = verarbeiteMessung(z, messung(600, ORT, 10, null))
    expect(z.halt).toEqual(vorher.halt)
  })

  it('nach dem Hintergrund am nächsten Rastplatz: alter Halt sofort weg, neuer mit eigener Kennung', () => {
    const vorher = steht(0, 10)
    const rast2 = verschiebe(ORT, 90_000, 0)
    let z = nachPause(vorher)
    z = verarbeiteMessung(z, messung(7200, rast2, 10, null))
    expect(z.halt).toBeNull()
    z = steht(7201, 7212, rast2, z)
    expect(z.halt?.bestaetigt).toBe(true)
    expect(z.halt?.seit).not.toBe(vorher.halt?.seit)
    expect(abstandM(z.halt!, rast2)).toBeLessThan(20)
  })
})
