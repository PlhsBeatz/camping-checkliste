import type { NearbyPlaceResult } from '@/app/api/places/nearby/route'
import { abstandM, type Messung, type Punkt } from '@/lib/halt-erkennung'
import type { RastGrund } from '@/lib/rast-vorschlag'

/**
 * Reiseprotokoll (#215): hält an Reisetagen fest, was das Gerät gemeldet und die Rast-Erkennung daraus
 * gemacht hat – zum Nachstellen verpasster Rastplätze. Es ist ein Bewegungsprofil und bleibt deshalb
 * auf dem Gerät: kein Versand, abschaltbar, nach 30 Tagen gelöscht, ohne Orte rund ums Zuhause.
 */
export const PROTOKOLL_TAGE = 30
export const PROTOKOLL_HEIMAT_RADIUS_M = 2000
export const PROTOKOLL_FORMAT = 1

/** Was die App gerade über die Reise weiß */
export type ProtokollLage = {
  grund: RastGrund
  reisetag: boolean
  gpsModus: string
  gpsAn: boolean
  gpsFehler: string | null
  anStrecke: boolean
  abschnitt: string | null
  strecken: { gesamt: number; geladen: number }
  halt: { seit: number; bestaetigt: boolean } | null
  urlaub: { start: string; abfahrt: string | null; ende: string } | null
  aufenthalte: Array<{ start: string | null; ende: string | null }>
}

export type ProtokollEreignis =
  | ({ typ: 'gps'; verworfen?: 'alt' | 'ungenau'; alterMs: number } & Omit<Messung, 't' | 'lat' | 'lng'> & Partial<Punkt>)
  | { typ: 'gpsFehler'; code: number }
  /** Aufzeichnung beginnt bzw. App vor/hinter dem Vordergrund; `pause` = Ortung nach Pause neu gestartet */
  | { typ: 'start' | 'sichtbar' | 'verborgen' | 'pause' }
  | { typ: 'lage'; lage: ProtokollLage }
  | { typ: 'suche'; ergebnis: 'fertig' | 'fehler' | 'warten'; anzahl: number; naechsterM: number | null }
  | { typ: 'antwort'; aktion: 'gespeichert' | 'geschlossen' }
  /** „Ich mache gerade Rast“ */
  | { typ: 'rastKnopf' }
  /** „Hier fehlte ein Vorschlag“ */
  | ({ typ: 'markierung'; lage: ProtokollLage | null } & Partial<Punkt>)

export type ProtokollEintrag = { id?: number; t: number; online: boolean; ortWeg?: true } & ProtokollEreignis

/**
 * Orte in Heimatnähe weglassen. Ist der Heimatort nicht bekannt, lässt sich das nicht prüfen –
 * dann fehlt der Ort immer. Grobe Positionen zählen schon, wenn das Zuhause im Fehlerkreis läge.
 */
export function ohneHeimatort(e: ProtokollEreignis, heimat: Punkt | null): ProtokollEreignis & { ortWeg?: true } {
  if (!('lat' in e) || e.lat == null || e.lng == null) return e
  const fehlerM = e.typ === 'gps' ? (e.genauigkeitM ?? 0) : 0
  if (heimat && abstandM({ lat: e.lat, lng: e.lng }, heimat) - fehlerM > PROTOKOLL_HEIMAT_RADIUS_M) return e
  const kopie = { ...e, ortWeg: true as const }
  delete kopie.lat
  delete kopie.lng
  return kopie
}

export function sucheEreignis(halt: Punkt, orte: NearbyPlaceResult[]): ProtokollEreignis {
  const abstaende = orte.map((o) => abstandM(o, halt))
  return {
    typ: 'suche',
    ergebnis: 'fertig',
    anzahl: orte.length,
    naechsterM: abstaende.length > 0 ? Math.round(Math.min(...abstaende)) : null,
  }
}

export function protokollDatei(
  eintraege: ProtokollEintrag[],
  meta: { app: string; geraet: string; zeitzone: string; exportiert: string }
): string {
  return JSON.stringify({ format: PROTOKOLL_FORMAT, ...meta, eintraege })
}

/** GPS-Messungen eines Protokolls – so läuft eine echte Fahrt noch einmal durch die Halt-Erkennung */
export function messungenAusProtokoll(eintraege: ProtokollEintrag[]): Messung[] {
  return eintraege.flatMap((e) =>
    e.typ === 'gps' && e.verworfen !== 'alt' && e.lat != null && e.lng != null
      ? [{ t: e.t, lat: e.lat, lng: e.lng, genauigkeitM: e.genauigkeitM, tempo: e.tempo }]
      : []
  )
}
