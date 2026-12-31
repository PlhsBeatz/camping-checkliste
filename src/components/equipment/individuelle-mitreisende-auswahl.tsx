'use client'

import { useTranslations } from 'next-intl'
import { useMemo } from 'react'
import { ChevronDown } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { AuswahlChip } from '@/components/auswahl-felder'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { sortMitreisendeNachRolleUndName } from '@/lib/mitreisenden-sort'
import type { MitreisendenZeile } from '@/lib/equipment-form'

interface IndividuelleMitreisendeAuswahlProps {
  mitreisende: MitreisendenZeile[]
  standardMitreisendeIds: string[]
  onStandardMitreisendeChange: (next: string[]) => void
  extraOpen: boolean
  onExtraOpenChange: (open: boolean) => void
}

export function IndividuelleMitreisendeAuswahl({
  mitreisende,
  standardMitreisendeIds,
  onStandardMitreisendeChange,
  extraOpen,
  onExtraOpenChange,
}: IndividuelleMitreisendeAuswahlProps) {
  const t = useTranslations('equipment.mitreisende')
  const standardMit = useMemo(
    () =>
      sortMitreisendeNachRolleUndName(mitreisende.filter((m) => m.urlaub_standard_mitnehmen)),
    [mitreisende]
  )
  const weitereMit = useMemo(
    () =>
      sortMitreisendeNachRolleUndName(mitreisende.filter((m) => !m.urlaub_standard_mitnehmen)),
    [mitreisende]
  )
  const kannEinklappen = standardMit.length > 0 && weitereMit.length > 0

  const toggleOne = (id: string, checked: boolean) => {
    if (checked) {
      if (!standardMitreisendeIds.includes(id))
        onStandardMitreisendeChange([...standardMitreisendeIds, id])
    } else {
      onStandardMitreisendeChange(standardMitreisendeIds.filter((x) => x !== id))
    }
  }

  const renderChips = (rows: MitreisendenZeile[]) => (
    <div className="mt-2 flex flex-wrap gap-2">
      {rows.map((m) => (
        <AuswahlChip
          key={m.id}
          checked={standardMitreisendeIds.includes(m.id)}
          onCheckedChange={(checked) => toggleOne(m.id, checked)}
        >
          {m.name}
        </AuswahlChip>
      ))}
    </div>
  )

  const anzuzeigen = kannEinklappen ? standardMit : sortMitreisendeNachRolleUndName(mitreisende)

  return (
    <div>
      <Label>{t('label')}</Label>
      {renderChips(anzuzeigen)}
      {kannEinklappen && (
        <Collapsible open={extraOpen} onOpenChange={onExtraOpenChange}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className={cn(
                'mt-1 flex min-h-10 items-center gap-1 text-sm text-muted-foreground hover:text-foreground',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm px-1 -ml-1'
              )}
            >
              <ChevronDown
                className={cn('h-3.5 w-3.5 shrink-0 transition-transform', extraOpen && 'rotate-180')}
              />
              {extraOpen ? t('showLess') : t('more', { count: weitereMit.length })}
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>{renderChips(weitereMit)}</CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}
