import type { Rastplatz } from '@/lib/db/types'
import { formatLand } from '@/lib/i18n/format'

export type RastplatzBewertungFilter = 'all' | 'empfehlung' | 'no_go'

export type RastplatzFilterState = {
  search: string
  filterLand: string
  filterBundesland: string
  filterBewertung: RastplatzBewertungFilter
  filterKategorie: string
  filterArchiv: string
}

export const DEFAULT_RASTPLATZ_FILTER: RastplatzFilterState = {
  search: '',
  filterLand: 'all',
  filterBundesland: 'all',
  filterBewertung: 'empfehlung',
  filterKategorie: 'all',
  filterArchiv: 'active',
}

export function filterRastplaetze(items: Rastplatz[], filter: RastplatzFilterState): Rastplatz[] {
  const q = filter.search.trim().toLowerCase()
  return items.filter((r) => {
    if (filter.filterArchiv === 'active' && r.is_archived) return false
    if (filter.filterArchiv === 'archived' && !r.is_archived) return false
    if (filter.filterLand !== 'all' && (r.land || '') !== filter.filterLand) return false
    if (filter.filterBundesland !== 'all' && (r.bundesland || '') !== filter.filterBundesland) {
      return false
    }
    if (filter.filterBewertung !== 'all' && r.bewertung !== filter.filterBewertung) return false
    if (filter.filterKategorie !== 'all' && r.kategorie !== filter.filterKategorie) return false
    if (!q) return true
    const hay = [r.name, r.ort, r.land, formatLand(r.land), r.bundesland, r.bemerkungen, ...r.merkmale]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
}
