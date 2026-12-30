'use client'

/**
 * Dezenter Hinweis am Ende einer Hauptkategorie: Was kommt erst am Abreisetag auf die Liste?
 */
import { useId, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, Sun } from 'lucide-react'
import type { Mitreisender, PackingItem, TransportVehicle } from '@/lib/db/types'
import { cn } from '@/lib/utils'

/** Wie `duration-200` unten: erst scrollen, wenn die volle Höhe steht */
const AUFKLAPPEN_MS = 220

export function AbreisetagHinweis({
  items,
  selectedProfile,
  mitreisende,
  transportVehicles,
  offen,
  onOffenChange,
}: {
  items: PackingItem[]
  selectedProfile: string | null
  /** Personen des aktuellen Profils, in der Reihenfolge der Anzeige */
  mitreisende: Mitreisender[]
  transportVehicles: TransportVehicle[]
  offen: boolean
  onOffenChange: (offen: boolean) => void
}) {
  const t = useTranslations('packliste.abreisetag')
  const listeId = useId()
  const rahmen = useRef<HTMLDivElement>(null)

  /** „Lotte, Theo · Wohnwagen“ */
  const unterzeile = (item: PackingItem) => {
    const personen = selectedProfile ? mitreisende.filter((m) => m.id === selectedProfile) : mitreisende
    const eintraege = item.mitreisenden_typ === 'pauschal' ? [] : (item.mitreisende ?? [])
    const dabei = personen.flatMap((p) => eintraege.find((m) => m.mitreisender_id === p.id) ?? [])
    const transportIds = new Set(
      dabei.length > 0 ? dabei.map((m) => m.transport_id ?? item.transport_id) : [item.transport_id]
    )
    return [
      dabei.length > 0 ? dabei.map((m) => m.mitreisender_name).join(', ') : t('all'),
      transportVehicles
        .filter((v) => transportIds.has(v.id))
        .map((v) => v.name)
        .join(', '),
    ]
      .filter(Boolean)
      .join(' · ')
  }

  const umschalten = () => {
    onOffenChange(!offen)
    // Der Hinweis steht ganz unten – aufgeklappte Einträge sonst außerhalb des Bildschirms
    if (!offen) setTimeout(() => rahmen.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), AUFKLAPPEN_MS)
  }

  return (
    <div ref={rahmen} className="scroll-mb-24" data-abreisetag-hinweis>
      <button
        type="button"
        aria-expanded={offen}
        aria-controls={listeId}
        onClick={umschalten}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg px-1 text-left text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <Sun className="h-5 w-5 shrink-0" aria-hidden />
        <span className="flex-1">{t('title')}</span>
        <span className="tabular-nums">{items.length}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none', offen && 'rotate-180')} aria-hidden />
      </button>
      <div
        className={cn(
          'grid transition-[grid-template-rows,visibility] duration-200 ease-out motion-reduce:transition-none',
          offen ? 'visible grid-rows-[1fr]' : 'invisible grid-rows-[0fr]'
        )}
      >
        <ul id={listeId} className="min-h-0 space-y-2.5 overflow-hidden pl-9 pr-1">
          {items.map((item) => (
            <li key={item.id} className="break-words first:pt-1 last:pb-2">
              <span className="block text-sm text-foreground">{item.was}</span>
              <span className="block text-[13px] text-muted-foreground">{unterzeile(item)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
