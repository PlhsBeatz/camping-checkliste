/**
 * Optimierungen ohne Server fortschreiben (offline bzw. Änderung in der Warteschlange).
 *
 * Rechnet wie `createOptimierung`/`updateOptimierung` in `db/optimierungen.ts`, damit der Eintrag bis zum
 * Abgleich so aussieht wie danach. Maßgeblich bleibt der Server.
 */
import { todayInAppTimezone } from '@/lib/app-timezone'
import type { Optimierung, Vacation } from '@/lib/db/types'
import { computeFaelligAm } from '@/lib/optimierung-faelligkeit'

export type OptimierungFelder = Partial<
  Pick<Optimierung, 'titel' | 'notiz' | 'status' | 'prioritaet' | 'faelligkeit_modus'>
> & { links?: string[] }

const STATUS_RANG: Record<Optimierung['status'], number> = {
  in_arbeit: 0,
  geplant: 1,
  idee: 2,
  erledigt: 3,
  verworfen: 4,
}
const PRIO_RANG = { hoch: 0, mittel: 1, niedrig: 2 } as const

/** Reihenfolge der Liste: Status, Priorität, eigene Reihenfolge, Anlagedatum */
export function sortOptimierungen(items: Optimierung[]): Optimierung[] {
  const prio = (o: Optimierung) => (o.prioritaet ? (PRIO_RANG[o.prioritaet] ?? 3) : 3)
  return [...items].sort(
    (a, b) =>
      (STATUS_RANG[a.status] ?? 99) - (STATUS_RANG[b.status] ?? 99) ||
      prio(a) - prio(b) ||
      a.reihenfolge - b.reihenfolge ||
      a.created_at.localeCompare(b.created_at)
  )
}

/** `vorher` mit den gesendeten Feldern; ohne `vorher` ein neuer Eintrag hinter allen in `items`. */
export function optimierungMitAenderung(
  items: Optimierung[],
  vorher: Optimierung | null,
  id: string,
  felder: OptimierungFelder,
  vacations: Vacation[],
  now = new Date()
): Optimierung {
  const { links, ...rest } = felder
  const basis: Optimierung = vorher ?? {
    id,
    titel: '',
    notiz: null,
    bereich: 'ausstattung',
    status: 'idee',
    prioritaet: 'mittel',
    zeitfenster: null,
    zeit_jahr: null,
    zeit_notiz: null,
    faelligkeit_modus: null,
    faellig_am: null,
    faelligkeit_bezug_am: null,
    reihenfolge: Math.max(-1, ...items.map((o) => o.reihenfolge)) + 1,
    created_at: now.toISOString(),
    links: [],
    foto_count: 0,
    cover_foto_id: null,
  }
  const neu = { ...basis, ...rest }

  const ohneFaelligkeit = neu.status === 'idee' || neu.status === 'verworfen'
  const modus = ohneFaelligkeit ? null : neu.faelligkeit_modus
  // Saisonstart zählt ab dem Tag, an dem die Fälligkeit gesetzt wurde
  const bezug =
    modus !== 'saisonstart'
      ? null
      : (basis.faelligkeit_modus === modus && basis.faelligkeit_bezug_am) || todayInAppTimezone(now)

  return {
    ...neu,
    faelligkeit_modus: modus,
    faelligkeit_bezug_am: bezug,
    faellig_am: computeFaelligAm(modus, vacations, { bezugYmd: bezug, now }),
    links: links
      ? links.map((url, i) => ({
          id: `${id}-link-${i}`,
          optimierung_id: id,
          url,
          reihenfolge: i,
          created_at: now.toISOString(),
        }))
      : basis.links,
  }
}

/** Ersetzt den Eintrag gleicher ID bzw. ergänzt ihn – nie doppelt. */
export function optimierungEinsetzen(items: Optimierung[], eintrag: Optimierung): Optimierung[] {
  return sortOptimierungen([...items.filter((o) => o.id !== eintrag.id), eintrag])
}
