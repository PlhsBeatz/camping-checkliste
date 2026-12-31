import {
  berechneAnzahl,
  type MengenRegel,
  type MengenRegelTyp,
  type SchwellwertStufe,
} from '@/lib/packing-quantity'

/** Regeln, die aus Grundwert, Reserve und Höchstmenge bestehen (alle außer fest und Stufen). */
export type RechenRegel = Extract<MengenRegel, { typ: 'pro_tag' | 'pro_n_tage' | 'pro_woche' }>
export type RechenZeile = 'grund' | 'reserve' | 'max'
export type RechenWerte = { grund: number; reserve: number; max: number | null }

/** Rechenarten, die im Formular zur Wahl stehen, wenn die Menge von der Reisedauer abhängt. */
export const RECHENARTEN = ['pro_tag', 'pro_n_tage', 'pro_woche', 'schwellwert'] as const satisfies readonly MengenRegelTyp[]
export type Rechenart = (typeof RECHENARTEN)[number]

export const VORSCHAU_TAGE = [3, 7, 14, 21] as const

const GRUNDFELD = { pro_tag: 'proTag', pro_n_tage: 'n', pro_woche: 'proWoche' } as const

type Felder = Partial<Record<string, number>>

export function istRechenRegel(regel: MengenRegel | null | undefined): regel is RechenRegel {
  return !!regel && regel.typ in GRUNDFELD
}

/** Startwerte einer neu gewählten Rechenart. */
export function neueRegel(art: Rechenart): MengenRegel {
  switch (art) {
    case 'pro_tag':
      return { typ: 'pro_tag', proTag: 1, reserve: 0 }
    case 'pro_n_tage':
      return { typ: 'pro_n_tage', n: 3 }
    case 'pro_woche':
      return { typ: 'pro_woche', proWoche: 1 }
    case 'schwellwert':
      return { typ: 'schwellwert', stufen: [{ abTage: 7, menge: 1 }] }
  }
}

/** Gültige Werte; bei Kindern fallen nicht gesetzte Felder auf die Erwachsenen zurück. */
export function rechenWerte(regel: RechenRegel, kind: boolean): RechenWerte {
  const basis = regel as unknown as Felder
  const abweichend = (kind ? (regel.kind ?? {}) : {}) as Felder
  const feld = GRUNDFELD[regel.typ]
  return {
    grund: abweichend[feld] ?? basis[feld] ?? 0,
    reserve: abweichend.reserve ?? basis.reserve ?? 0,
    max: abweichend.max ?? basis.max ?? null,
  }
}

/** Ob ein Kinderwert eigens gesetzt ist – sonst steht „wie Erwachsene“ daneben. */
export function kindWeichtAb(regel: RechenRegel, zeile: RechenZeile): boolean {
  const feld = zeile === 'grund' ? GRUNDFELD[regel.typ] : zeile
  return ((regel.kind ?? {}) as Felder)[feld] != null
}

const runde = (n: number) => Math.round(n * 100) / 100

/**
 * Ein Tipp auf Plus oder Minus. Höchstmenge: Minus unter 1 hebt sie bei Erwachsenen auf, Plus ohne
 * Höchstmenge beginnt bei der Menge für 14 Tage. Ein Kinderwert, der wieder dem der Erwachsenen
 * entspricht, wird entfernt und folgt ihnen damit wieder.
 */
export function mengenSchritt(
  regel: RechenRegel,
  zeile: RechenZeile,
  richtung: 1 | -1,
  kind: boolean
): RechenRegel {
  const werte = rechenWerte(regel, kind)
  let next: number | null
  if (zeile === 'grund') {
    const weite = regel.typ === 'pro_tag' ? 0.5 : 1
    const ziel = runde(werte.grund + richtung * weite)
    next = ziel < weite ? Math.min(werte.grund, weite) : ziel
  } else if (zeile === 'reserve') {
    next = Math.max(0, werte.reserve + richtung)
  } else if (werte.max == null) {
    next = richtung > 0 ? Math.max(1, zerlegeMenge(regel, 14, kind).gesamt) : null
  } else {
    const ziel = werte.max + richtung
    next = ziel >= 1 ? ziel : kind ? Math.min(werte.max, 1) : null
  }

  const feld = zeile === 'grund' ? GRUNDFELD[regel.typ] : zeile
  if (!kind) {
    const { [feld]: _alt, ...rest } = regel as unknown as Felder
    return (next == null ? rest : { ...rest, [feld]: next }) as unknown as RechenRegel
  }
  const { [feld]: _alt, ...rest } = (regel.kind ?? {}) as Felder
  const wieErwachsene = next === rechenWerte(regel, false)[zeile]
  return { ...regel, kind: next == null || wieErwachsene ? rest : { ...rest, [feld]: next } } as RechenRegel
}

export type MengenAnteile = {
  /** Grundmenge ohne Reserve, höchstens bis zur Höchstmenge */
  grund: number
  reserve: number
  /** Was die Höchstmenge abschneidet */
  abgeschnitten: number
  gesamt: number
}

/** Zerlegt die Menge einer Reisedauer für die Balken; `gesamt` ist immer das Ergebnis von `berechneAnzahl`. */
export function zerlegeMenge(regel: MengenRegel, tage: number, kind: boolean): MengenAnteile {
  const gesamt = berechneAnzahl(regel, tage, kind)
  if (!istRechenRegel(regel)) return { grund: gesamt, reserve: 0, abgeschnitten: 0, gesamt }
  const { max: _ohneMax, ...offen } = regel
  const { max: _ohneKindMax, ...kindOffen } = (regel.kind ?? {}) as Felder
  const ohneMax = berechneAnzahl({ ...offen, kind: kindOffen } as MengenRegel, tage, kind)
  const { reserve } = rechenWerte(regel, kind)
  const grund = Math.min(Math.max(0, ohneMax - reserve), gesamt)
  return { grund, reserve: gesamt - grund, abgeschnitten: ohneMax - gesamt, gesamt }
}

/** Schaltet eigene Werte für Kinder ein oder aus. */
export function mitKinderwerten(regel: MengenRegel, an: boolean): MengenRegel {
  if (!an) {
    const { kind: _weg, ...rest } = regel
    return rest as MengenRegel
  }
  if (regel.kind) return regel
  if (regel.typ === 'fest') return { ...regel, kind: { anzahl: regel.anzahl } }
  if (regel.typ === 'schwellwert') return { ...regel, kind: { stufen: regel.stufen.map((s) => ({ ...s })) } }
  return { ...regel, kind: {} } as MengenRegel
}

/** Entfernt einen leeren Kinder-Block, der nichts bewirkt. */
export function bereinigeRegel(regel: MengenRegel | null): MengenRegel | null {
  if (!regel?.kind || Object.values(regel.kind).some((v) => v != null)) return regel
  return mitKinderwerten(regel, false)
}

/** Früheste Reisedauer, ab der bei Stufen überhaupt etwas eingepackt wird. */
export function ersteStufeAbTage(stufen: SchwellwertStufe[]): number | null {
  const mitMenge = stufen.filter((s) => s.menge > 0).map((s) => s.abTage)
  return mitMenge.length > 0 ? Math.min(...mitMenge) : null
}
