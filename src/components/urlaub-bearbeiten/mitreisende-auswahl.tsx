'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown } from 'lucide-react'
import { Aufklappen } from '@/components/aufklappen'
import { AuswahlChip } from '@/components/auswahl-felder'
import type { Mitreisender } from '@/lib/db/types'
import { sortMitreisendeNachRolleUndName } from '@/lib/mitreisenden-sort'
import { groupAllMitreisendeByGruppe } from '@/lib/pack-profile-groups'
import { cn } from '@/lib/utils'

/** Wer mitkommt: Standard-Mitreisende direkt, alle anderen je Haushalt unter „Weitere“. */
export function MitreisendeAuswahl({
  alle,
  gewaehlt,
  onChange,
  neu,
}: {
  alle: Mitreisender[]
  gewaehlt: string[]
  onChange: (ids: string[]) => void
  neu: boolean
}) {
  const t = useTranslations('urlaube.mitreisende')
  const tm = useTranslations('mitreisende')
  const standard = useMemo(
    () => sortMitreisendeNachRolleUndName(alle.filter((m) => m.urlaub_standard_mitnehmen)),
    [alle]
  )
  const weitere = useMemo(() => alle.filter((m) => !m.urlaub_standard_mitnehmen), [alle])
  const gruppen = useMemo(() => groupAllMitreisendeByGruppe(weitere, tm('noHousehold')), [weitere, tm])
  const weitereDabei = weitere.filter((m) => gewaehlt.includes(m.id)).length
  const [offen, setOffen] = useState(weitereDabei > 0)

  if (alle.length === 0) return <p className="text-sm text-muted-foreground">{t('keineAngelegt')}</p>

  const chips = (personen: Mitreisender[]) => (
    <div className="flex flex-wrap gap-2">
      {personen.map((m) => (
        <AuswahlChip
          key={m.id}
          checked={gewaehlt.includes(m.id)}
          onCheckedChange={(an) =>
            onChange(an ? [...gewaehlt, m.id] : gewaehlt.filter((id) => id !== m.id))
          }
        >
          {m.name}
        </AuswahlChip>
      ))}
    </div>
  )

  const nachHaushalt = (
    <div className="space-y-4">
      {gruppen.map((g) => (
        <div key={g.id} className="space-y-2">
          {gruppen.length > 1 && <p className="text-sm font-medium">{g.name}</p>}
          {chips(g.members)}
        </div>
      ))}
    </div>
  )

  if (standard.length === 0) return nachHaushalt

  return (
    <div className="space-y-4">
      {chips(standard)}
      {neu && (
        <p className="text-sm text-muted-foreground">{t('standardHinweis')}</p>
      )}
      {weitere.length > 0 && (
        <div className="border-t border-subtle pt-2">
          <button
            type="button"
            onClick={() => setOffen((o) => !o)}
            aria-expanded={offen}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md text-left text-sm font-semibold"
          >
            <span>
              {t('weitere')}
              <span className="ml-2 font-normal text-muted-foreground">
                {t('weitereDabei', { dabei: weitereDabei, gesamt: weitere.length })}
              </span>
            </span>
            <ChevronDown
              className={cn('h-4 w-4 shrink-0 transition-transform', offen && 'rotate-180')}
              aria-hidden
            />
          </button>
          <Aufklappen offen={offen}>
            <div className="pt-2">{nachHaushalt}</div>
          </Aufklappen>
        </div>
      )}
    </div>
  )
}
