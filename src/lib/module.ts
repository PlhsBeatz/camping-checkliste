/**
 * Module je Team (#255). Kern (Heute, Packliste, Pack-Status, Urlaube, Ausrüstung, Campingplätze) ist
 * immer an; alles hier lässt sich je Team ein- und ausschalten. Module mit Fremd-API kosten Geld und
 * sind nur wählbar, wenn der Schlüssel plattformweit eingerichtet ist. Client-tauglich (keine DB).
 */

export const MODULE = [
  'rastplaetze',
  'sonnen_ausrichtung',
  'checklisten',
  'wartung',
  'verbrauch',
  'optimierungen',
  'vorschlaege',
  'buchungsimport',
  'ki_recherche',
  'google_dienste',
] as const

export type Modul = (typeof MODULE)[number]

export type FremdApi = 'openrouter' | 'google'

/** Fremd-API je Modul und die Werte von `api_nutzung.modul`, die ihm zugerechnet werden */
export const MODUL_FREMD_API: Partial<Record<Modul, { api: FremdApi; nutzung: readonly string[] }>> = {
  buchungsimport: { api: 'openrouter', nutzung: ['buchungsanalyse'] },
  ki_recherche: { api: 'openrouter', nutzung: ['kategorievorschlag', 'platzplan', 'wohnwagen_katalog', 'xor_bestaetigung'] },
  google_dienste: {
    api: 'google',
    nutzung: [
      'places_details',
      'places_details_legacy',
      'places_text_search',
      'places_nearby',
      'places_photo',
      'directions',
      'distance_matrix',
    ],
  },
}

/** Variable, ohne die eine Fremd-API plattformweit nicht verfügbar ist */
export const FREMD_API_SCHLUESSEL: Record<FremdApi, string> = {
  openrouter: 'OPENROUTER_API_KEY',
  google: 'GOOGLE_MAPS_API_KEY',
}

export function istModul(wert: unknown): wert is Modul {
  return typeof wert === 'string' && (MODULE as readonly string[]).includes(wert)
}

/** Modul, dem ein Eintrag aus `api_nutzung` gehört (OpenRouter-Funktion bzw. Google-SKU) */
export function modulFuerNutzung(nutzung: string): Modul | null {
  for (const m of MODULE) if (MODUL_FREMD_API[m]?.nutzung.includes(nutzung)) return m
  return null
}

/** Ist die Fremd-API des Moduls plattformweit eingerichtet? Module ohne Fremd-API: immer */
export function modulPlattformVerfuegbar(modul: Modul, env: Record<string, unknown>): boolean {
  const fremd = MODUL_FREMD_API[modul]
  if (!fremd) return true
  const wert = env[FREMD_API_SCHLUESSEL[fremd.api]]
  return typeof wert === 'string' && wert.trim() !== ''
}
