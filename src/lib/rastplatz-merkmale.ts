export type RastplatzMerkmalId =
  | 'sauber'
  | 'fruehstueck'
  | 'wohnwagen_parkplatz'
  | 'wc_dusche'
  | 'spielplatz'
  | 'ruhig'
  | 'viel_verkehr'
  | 'teuer'
  | 'günstig'
  | 'schmutzig'
  | 'voll'
  | 'wenig_platz'

/** Gespeicherte IDs; Anzeigenamen unter `rastplaetze.merkmal` (Hook `useMerkmalLabel`) */
export const RASTPLATZ_MERKMALE: readonly RastplatzMerkmalId[] = [
  'sauber',
  'fruehstueck',
  'wohnwagen_parkplatz',
  'wc_dusche',
  'spielplatz',
  'ruhig',
  'viel_verkehr',
  'teuer',
  'günstig',
  'schmutzig',
  'voll',
  'wenig_platz',
]

export function isRastplatzMerkmal(id: string): id is RastplatzMerkmalId {
  return (RASTPLATZ_MERKMALE as readonly string[]).includes(id)
}
