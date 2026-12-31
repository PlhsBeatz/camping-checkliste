import type { CampingplatzAddressResolve } from '@/components/campingplatz-address-autocomplete'
import type { Campingplatz } from '@/lib/db/types'
import { STANDARD_LAND } from '@/lib/laender'
import { textsDiffer, type PlaceChangeField } from '@/lib/place-field-changes'
import { preparePlaceFieldChange } from '@/lib/place-value-normalize'

export type PlatzTyp = 'Durchreise' | 'Urlaubsplatz' | 'Stellplatz'

/**
 * Bedeutung eines Platzes für kommende Urlaube. Gespeichert wird sie weiter in `aufwunschliste`
 * (steht in der Liste) und `top_favorit` (mit Stern vorn).
 */
export const VORHABEN = ['liebling', 'infrage', 'nicht'] as const
export type Vorhaben = (typeof VORHABEN)[number]

type VorhabenFelder = { aufwunschliste?: boolean; top_favorit?: boolean }

export function vorhabenAus(platz: VorhabenFelder): Vorhaben {
  if (platz.top_favorit) return 'liebling'
  return platz.aufwunschliste === false ? 'nicht' : 'infrage'
}

export function vorhabenFelder(vorhaben: Vorhaben): Required<VorhabenFelder> {
  return { aufwunschliste: vorhaben !== 'nicht', top_favorit: vorhaben === 'liebling' }
}

/** Altbestand: Favorit, der in der Liste ausgeblendet ist. Das Formular kennt diese Kombination nicht mehr. */
export function istAusgeblendeterLiebling(platz: VorhabenFelder | null | undefined): boolean {
  return !!platz?.top_favorit && platz.aufwunschliste === false
}

export interface CampingplatzFormular {
  name: string
  land: string
  bundesland: string
  ort: string
  webseite: string
  video_link: string
  platz_typ: PlatzTyp
  adresse: string
  lat: number | null
  lng: number | null
  pros: string[]
  cons: string[]
  vorhaben: Vorhaben
  platzplan_url: string
  platzplan_url_vorlage: string
  platzplan_hinweis: string
  google_place_id: string
  telefon: string
  oeffnungszeiten: string
}

export function leeresFormular(): CampingplatzFormular {
  return {
    name: '',
    land: STANDARD_LAND,
    bundesland: '',
    ort: '',
    webseite: '',
    video_link: '',
    platz_typ: 'Urlaubsplatz',
    adresse: '',
    lat: null,
    lng: null,
    pros: [''],
    cons: [''],
    vorhaben: 'infrage',
    platzplan_url: '',
    platzplan_url_vorlage: '',
    platzplan_hinweis: '',
    google_place_id: '',
    telefon: '',
    oeffnungszeiten: '',
  }
}

export function formularAus(platz: Campingplatz): CampingplatzFormular {
  return {
    name: platz.name,
    land: platz.land,
    bundesland: platz.bundesland ?? '',
    ort: platz.ort,
    webseite: platz.webseite ?? '',
    video_link: platz.video_link ?? '',
    platz_typ: platz.platz_typ,
    adresse: platz.adresse ?? '',
    lat: platz.lat ?? null,
    lng: platz.lng ?? null,
    pros: platz.pros.length ? platz.pros : [''],
    cons: platz.cons.length ? platz.cons : [''],
    vorhaben: vorhabenAus(platz),
    platzplan_url: platz.platzplan_url ?? '',
    platzplan_url_vorlage: platz.platzplan_url_vorlage ?? '',
    platzplan_hinweis: platz.platzplan_hinweis ?? '',
    google_place_id: platz.google_place_id ?? '',
    telefon: platz.telefon ?? '',
    oeffnungszeiten: platz.oeffnungszeiten ?? '',
  }
}

/** Felder für die API: getrimmt, Leeres als `null` */
export function speicherFelder(form: CampingplatzFormular) {
  const oderNull = (wert: string) => wert.trim() || null
  const punkte = (liste: string[]) => liste.map((p) => p.trim()).filter(Boolean)
  return {
    name: form.name.trim(),
    land: form.land.trim(),
    bundesland: oderNull(form.bundesland),
    ort: form.ort.trim(),
    webseite: oderNull(form.webseite),
    video_link: oderNull(form.video_link),
    platz_typ: form.platz_typ,
    adresse: oderNull(form.adresse),
    lat: form.lat,
    lng: form.lng,
    pros: punkte(form.pros),
    cons: punkte(form.cons),
    ...vorhabenFelder(form.vorhaben),
    platzplan_url: oderNull(form.platzplan_url),
    platzplan_url_vorlage: oderNull(form.platzplan_url_vorlage),
    platzplan_hinweis: oderNull(form.platzplan_hinweis),
    google_place_id: oderNull(form.google_place_id),
    telefon: oderNull(form.telefon),
    oeffnungszeiten: oderNull(form.oeffnungszeiten),
  }
}

/** Gefundener Wert, der vom bisherigen abweicht – gewählt ist, was im Formular steht. */
export type Abweichung = { field: PlaceChangeField; bisher: string; neu: string }

/** Lage und Google-Eintrag, die zu einer neu gewählten Fundstelle gehören */
export type Fundstelle = { google_place_id: string; lat: number | null; lng: number | null }

/** Vorschläge (Daten prüfen) gegen das Formular; was dort schon so steht, entfällt. */
export function abweichungenAusVorschlag(
  form: CampingplatzFormular,
  aenderungen: readonly { field: PlaceChangeField; proposed: string }[]
): Abweichung[] {
  return aenderungen
    .filter((a) => textsDiffer(form[a.field], a.proposed))
    .map((a) => ({ field: a.field, bisher: form[a.field], neu: a.proposed }))
}

function ortsFelder(ort: CampingplatzAddressResolve): Partial<Record<PlaceChangeField, string | null | undefined>> {
  return {
    name: ort.placeName,
    adresse: ort.address,
    ort: ort.ort,
    bundesland: ort.bundesland,
    land: ort.land,
    webseite: ort.website,
    telefon: ort.telefon,
    oeffnungszeiten: ort.oeffnungszeiten,
  }
}

/** Anderer Google-Eintrag für einen gespeicherten Platz: vergleichen statt überschreiben. */
export function abweichungenAusOrt(form: CampingplatzFormular, ort: CampingplatzAddressResolve): Abweichung[] {
  const felder = ortsFelder(ort)
  return (Object.keys(felder) as PlaceChangeField[]).flatMap((field) => {
    const aenderung = preparePlaceFieldChange(field, form[field], felder[field])
    if (!aenderung) return []
    // Öffnungszeiten behalten ihre Zeilen, die Aufbereitung fasst sie zusammen
    const neu = field === 'oeffnungszeiten' ? (felder[field] ?? '').trim() : aenderung.proposed
    return [{ field, bisher: form[field], neu }]
  })
}

/** Weitere Funde ergänzen; „Bisher“ bleibt der Wert vor der ersten Prüfung. */
export function mischeAbweichungen(alt: readonly Abweichung[], neu: readonly Abweichung[]): Abweichung[] {
  const ergaenzt = neu.map((n) => ({ ...n, bisher: alt.find((a) => a.field === n.field)?.bisher ?? n.bisher }))
  return [...alt.filter((a) => !neu.some((n) => n.field === a.field)), ...ergaenzt]
}

export function mitNeuenWerten(form: CampingplatzFormular, abweichungen: readonly Abweichung[]): CampingplatzFormular {
  const next = { ...form }
  for (const a of abweichungen) next[a.field] = a.neu
  return next
}

export const istNeuGewaehlt = (form: CampingplatzFormular, a: Abweichung) => form[a.field] === a.neu

/**
 * Eintrag und Lage folgen der Wahl: Wer überall beim Bisherigen bleibt, behält auch den alten Eintrag;
 * die Koordinaten gehören zur Adresse.
 */
export function mitFundstelle(
  form: CampingplatzFormular,
  abweichungen: readonly Abweichung[],
  fundstelle: Fundstelle | null
): CampingplatzFormular {
  if (!fundstelle) return form
  if (abweichungen.length > 0 && !abweichungen.some((a) => istNeuGewaehlt(form, a))) return form
  const adresse = abweichungen.find((a) => a.field === 'adresse')
  const neueLage = fundstelle.lat != null && fundstelle.lng != null && (!adresse || istNeuGewaehlt(form, adresse))
  return {
    ...form,
    google_place_id: fundstelle.google_place_id || form.google_place_id,
    ...(neueLage && { lat: fundstelle.lat, lng: fundstelle.lng }),
  }
}

/**
 * Neuer Platz aus Google. `ersetzen`: Vorher war schon ein anderer Eintrag gewählt – dessen Angaben
 * dürfen nicht stehen bleiben, wenn der neue sie nicht kennt.
 */
export function mitOrt(
  form: CampingplatzFormular,
  ort: CampingplatzAddressResolve,
  ersetzen: boolean
): CampingplatzFormular {
  const wert = (neu: string | null | undefined, alt: string) => neu?.trim() || (ersetzen ? '' : alt)
  return {
    ...form,
    name: ort.placeName?.trim() || form.name,
    adresse: ort.address,
    lat: ort.lat,
    lng: ort.lng,
    ort: wert(ort.ort, form.ort),
    bundesland: wert(ort.bundesland, form.bundesland),
    land: ort.land ?? form.land,
    webseite: wert(ort.website, form.webseite),
    google_place_id: ort.googlePlaceId ?? '',
    telefon: wert(ort.telefon, form.telefon),
    oeffnungszeiten: wert(ort.oeffnungszeiten, form.oeffnungszeiten),
    platzplan_url: ersetzen ? '' : form.platzplan_url,
  }
}

export type PflichtFeld = 'name' | 'ort'

/** Erstes fehlendes Pflichtfeld; Land und Typ sind immer belegt */
export function fehlendesPflichtfeld(form: CampingplatzFormular): PflichtFeld | null {
  if (!form.name.trim()) return 'name'
  if (!form.ort.trim()) return 'ort'
  return null
}
