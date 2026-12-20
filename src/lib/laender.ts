/**
 * Länder als ISO-3166-1-alpha-2-Codes (#415). Gespeichert wird der Code („DE“), angezeigt der Name in
 * der Sprache der Seite (`formatLand` in `src/lib/i18n/format.ts`). Unbekannte Werte bleiben, wie sie
 * sind, damit beim Umstellen nichts verloren geht – sie werden roh angezeigt.
 */
import { countryIso2ForLandName } from '@/lib/country-flag-emoji'

/** Länder der Auswahl (Campingländer Europas und Umgebung) mit deutschem Namen für Altdaten/Adressen */
export const LAND_NAMEN_DE: Readonly<Record<string, string>> = {
  DE: 'Deutschland',
  AT: 'Österreich',
  CH: 'Schweiz',
  IT: 'Italien',
  FR: 'Frankreich',
  ES: 'Spanien',
  PT: 'Portugal',
  NL: 'Niederlande',
  BE: 'Belgien',
  LU: 'Luxemburg',
  DK: 'Dänemark',
  SE: 'Schweden',
  NO: 'Norwegen',
  FI: 'Finnland',
  IS: 'Island',
  IE: 'Irland',
  GB: 'Vereinigtes Königreich',
  PL: 'Polen',
  CZ: 'Tschechien',
  SK: 'Slowakei',
  HU: 'Ungarn',
  RO: 'Rumänien',
  BG: 'Bulgarien',
  GR: 'Griechenland',
  CY: 'Zypern',
  MT: 'Malta',
  HR: 'Kroatien',
  SI: 'Slowenien',
  RS: 'Serbien',
  BA: 'Bosnien und Herzegowina',
  ME: 'Montenegro',
  MK: 'Nordmazedonien',
  AL: 'Albanien',
  XK: 'Kosovo',
  TR: 'Türkei',
  TN: 'Tunesien',
  MA: 'Marokko',
  EG: 'Ägypten',
  LI: 'Liechtenstein',
  AD: 'Andorra',
  MC: 'Monaco',
  SM: 'San Marino',
  VA: 'Vatikanstadt',
  LV: 'Lettland',
  LT: 'Litauen',
  EE: 'Estland',
  UA: 'Ukraine',
  US: 'USA',
  CA: 'Kanada',
}

/** Codes der Länderauswahl */
export const LAENDER_CODES: readonly string[] = Object.keys(LAND_NAMEN_DE)

/** Standard für neue Plätze */
export const STANDARD_LAND = 'DE'

/** Ist der Wert schon ein ISO-Code (zwei Großbuchstaben)? */
export function istLandCode(wert: string | null | undefined): wert is string {
  return typeof wert === 'string' && /^[A-Z]{2}$/.test(wert)
}

/** ISO-Code aus Name (de/en/…) oder Code; `null`, wenn nicht erkennbar */
export function landCode(wert: string | null | undefined): string | null {
  const t = (wert ?? '').trim()
  if (!t) return null
  return countryIso2ForLandName(t)
}

/** Zum Speichern: ISO-Code, wenn erkennbar, sonst der getrimmte Wert (nichts verlieren); leer → `null` */
export function normalisiereLand(wert: string | null | undefined): string | null {
  const t = (wert ?? '').trim()
  if (!t) return null
  return landCode(t) ?? t
}
