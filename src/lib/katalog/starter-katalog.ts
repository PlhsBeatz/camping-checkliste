/**
 * Starter-Katalog der Gegenstandsarten (#256, Plan §12.1): hierarchisch, je Eintrag Reisearten und Detailgrad.
 * Quelle ist `starter-katalog.json` (vom Betreiber im Repo gepflegt). Client-tauglich – keine DB-Zugriffe.
 */
import type { MengenRegel } from '@/lib/packing-quantity'
import katalogJson from './starter-katalog.json'

export const REISEARTEN = ['wohnwagen', 'wohnmobil', 'zelt'] as const
export type Reiseart = (typeof REISEARTEN)[number]

export const DETAILGRADE = ['grob', 'mittel', 'fein'] as const
export type Detailgrad = (typeof DETAILGRADE)[number]

export interface KatalogArtikel {
  id: string
  titel: string
  detailgrad: Detailgrad
  /** Ohne Angabe: alle Reisearten */
  reisearten?: Reiseart[]
  /** `alle`: je Mitreisendem; Standard `pauschal` */
  mitreisende?: 'alle' | 'pauschal'
  anzahl?: number
  mengenregel?: MengenRegel
  /** Feinere Gegenstandsarten – ersetzen den Eintrag, sobald der Detailgrad sie einschließt */
  kinder?: KatalogArtikel[]
}

export interface KatalogKategorie {
  id: string
  titel: string
  artikel: KatalogArtikel[]
}

export interface KatalogHauptkategorie {
  id: string
  titel: string
  kategorien: KatalogKategorie[]
}

export interface StarterKatalog {
  version: number
  hauptkategorien: KatalogHauptkategorie[]
}

export const STARTER_KATALOG = katalogJson as StarterKatalog

/** Ein ausgewählter Gegenstand samt Ort im Katalog */
export interface KatalogAuswahl {
  hauptkategorie: { id: string; titel: string }
  kategorie: { id: string; titel: string }
  artikel: Omit<KatalogArtikel, 'kinder'>
}

const rang = (g: Detailgrad) => DETAILGRADE.indexOf(g)

function passt(a: KatalogArtikel, reiseart: Reiseart, grad: Detailgrad): boolean {
  return rang(a.detailgrad) <= rang(grad) && (!a.reisearten || a.reisearten.includes(reiseart))
}

/** Blätter für Reiseart und Detailgrad: ein Eintrag mit passenden Kindern wird durch diese ersetzt */
function waehle(artikel: KatalogArtikel[], reiseart: Reiseart, grad: Detailgrad): Array<Omit<KatalogArtikel, 'kinder'>> {
  return artikel.flatMap((a) => {
    if (!passt(a, reiseart, grad)) return []
    const kinder = waehle(a.kinder ?? [], reiseart, grad)
    if (kinder.length > 0) return kinder
    const { kinder: _ignoriert, ...ohneKinder } = a
    return [ohneKinder]
  })
}

export function waehleStarterAusruestung(
  reiseart: Reiseart,
  grad: Detailgrad,
  katalog: StarterKatalog = STARTER_KATALOG
): KatalogAuswahl[] {
  return katalog.hauptkategorien.flatMap((hk) =>
    hk.kategorien.flatMap((k) =>
      waehle(k.artikel, reiseart, grad).map((artikel) => ({
        hauptkategorie: { id: hk.id, titel: hk.titel },
        kategorie: { id: k.id, titel: k.titel },
        artikel,
      }))
    )
  )
}
