/**
 * Einrichtungsassistent für neue Teams: gemeinsame Typen und Vorgaben für Client und Server.
 * Konzept: docs/konzept-onboarding.md. Client-tauglich – keine DB-Zugriffe.
 */
import type { Reiseart } from '@/lib/katalog/starter-katalog'
import type { Modul } from '@/lib/module'
import type { Fahrzeugtyp } from '@/lib/transport-types'

/** Rolle eines Fahrzeugs im Assistenten – je Rolle höchstens ein Fahrzeug */
export const FAHRZEUGROLLEN = ['auto', 'wohnwagen', 'wohnmobil'] as const
export type Fahrzeugrolle = (typeof FAHRZEUGROLLEN)[number]

/** Fahrzeuge je Reiseart; das letzte ist der vorgeschlagene Packort */
export const ROLLEN_JE_REISEART: Record<Reiseart, readonly Fahrzeugrolle[]> = {
  wohnwagen: ['auto', 'wohnwagen'],
  wohnmobil: ['wohnmobil'],
  zelt: ['auto'],
}

/** Vorhandene Fahrzeuge dieser Typen gelten als Fahrzeug der Rolle; der erste Typ gilt beim Anlegen */
export const TYPEN_JE_ROLLE: Record<Fahrzeugrolle, readonly [Fahrzeugtyp, ...Fahrzeugtyp[]]> = {
  auto: ['auto'],
  wohnwagen: ['wohnwagen', 'faltcaravan'],
  wohnmobil: ['wohnmobil', 'kastenwagen'],
}

export interface Fahrzeuggewichte {
  zulGesamtgewicht: number
  eigengewicht: number
}

/** Gerundete Richtwerte aus einzelnen Modellen, kein Marktdurchschnitt (Herkunft: Konzept, Abschnitt 7) */
export const SCHAETZGEWICHTE: Record<Fahrzeugrolle, Fahrzeuggewichte> = {
  auto: { zulGesamtgewicht: 2100, eigengewicht: 1600 },
  wohnwagen: { zulGesamtgewicht: 1500, eigengewicht: 1300 },
  wohnmobil: { zulGesamtgewicht: 3500, eigengewicht: 2900 },
}

/** Pflichtschritte: 1 Reiseart, 2 Personen, 3 Fahrzeuge, 4 Ausrüstung */
export const LETZTER_PFLICHTSCHRITT = 4
export const MAX_PERSONEN = 20

export interface EinrichtungPerson {
  id: string
  name: string
  kind: boolean
  /** Mit einem Konto verknüpft – lässt sich im Assistenten nicht entfernen */
  verknuepft: boolean
}

export interface EinrichtungFahrzeug extends Fahrzeuggewichte {
  id: string
  name: string
}

/** Antwort von GET und POST /api/onboarding */
export interface EinrichtungDaten {
  reiseart: Reiseart | null
  /** Nächster offener Schritt; 0 = noch nicht begonnen */
  schritt: number
  haushaltName: string
  personen: EinrichtungPerson[]
  fahrzeuge: Partial<Record<Fahrzeugrolle, EinrichtungFahrzeug>>
  gewichteGeschaetzt: boolean
}

// --- Extras (nach den Pflichtschritten, einzeln überspringbar) -----------------------------------

export const EXTRAS = ['heimatadresse', 'funktionen', 'mitpacker', 'urlaub'] as const
export type Extra = (typeof EXTRAS)[number]

/** Vorauswahl im Schritt „Funktionen“ */
export const VORGEWAEHLTE_MODULE: readonly Modul[] = ['checklisten', 'wartung']

export interface EinrichtungExtra {
  extra: Extra
  erledigt: boolean
}

export interface EinrichtungMitpacker {
  id: string
  name: string
  kind: boolean
  /** Hat ein Konto im Team */
  verknuepft: boolean
  /** Hat eine offene, gültige Einladung */
  eingeladen: boolean
}

/** Antwort von GET /api/onboarding/extras */
export interface EinrichtungExtras {
  reiseart: Reiseart | null
  /** Nur die für diese Person gültigen Extras, in fester Reihenfolge */
  extras: EinrichtungExtra[]
  /** Personen des Haushalts */
  personen: EinrichtungMitpacker[]
  /** Einschaltbare Module mit Stand; leer, wenn die Person sie nicht schalten darf */
  module: Array<{ modul: Modul; aktiv: boolean }>
  /** Der Betreiber gibt nicht alle Module frei */
  moduleEingeschraenkt: boolean
}

/** Offenes aus der Einrichtung für „Heute“ (Teil von GET /api/attention) */
export interface EinrichtungHinweise {
  extras: Extra[]
  /** Namen der Fahrzeuge, die noch mit Schätzgewichten rechnen */
  geschaetzt: string[]
}
