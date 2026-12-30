import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, Loader2 } from 'lucide-react'
import { Aufklappen } from '@/components/aufklappen'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { WeightInput } from '@/components/ui/weight-input'
import { apiFehlertext } from '@/lib/api-fehlertext'
import type { ApiResponse } from '@/lib/api-types'
import type { PackEntryWeightScope, PackStatusData, PackStatusEntryOhneGewicht } from '@/lib/db/pack-status'
import { enqueueSync } from '@/lib/offline-sync'
import { isOffline, showOfflineToast } from '@/lib/offline-toast'
import { cn, formatWeight, parseWeightInput } from '@/lib/utils'

function MissingWeightEntryRow({
  entry,
  vacationId,
  onSaved,
}: {
  entry: PackStatusEntryOhneGewicht
  vacationId: string
  onSaved: (data: PackStatusData) => void
}) {
  const t = useTranslations('packStatus.entry')
  const tc = useTranslations('common')
  const [expanded, setExpanded] = useState(false)
  const [weightStr, setWeightStr] = useState('')
  const [scope, setScope] = useState<PackEntryWeightScope>('packlist')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const parsedWeight = parseWeightInput(weightStr)
  const effectiveQty = entry.effective_anzahl ?? entry.anzahl
  const totalWeight =
    parsedWeight != null && parsedWeight > 0 && effectiveQty > 0
      ? parsedWeight * effectiveQty
      : null
  const isPersonBound = entry.mitreisenden_typ != null && entry.mitreisenden_typ !== 'pauschal'

  const handleSave = async () => {
    if (parsedWeight == null || parsedWeight <= 0) {
      setError(t('ungueltig'))
      return
    }
    setSaving(true)
    setError(null)
    const payload = {
      packEntryId: entry.id,
      weight: parsedWeight,
      scope: entry.is_temporaer ? ('packlist' as const) : scope,
    }

    try {
      const res = await fetch('/api/pack-status/entry-weight', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json()) as ApiResponse<PackStatusData>
      if (data.success && data.data) {
        onSaved(data.data)
        setExpanded(false)
        setWeightStr('')
        return
      }
      setError(apiFehlertext(data) ?? t('speichernFehler'))
    } catch {
      if (isOffline()) {
        await enqueueSync('pack-status-entry-weight', 'patch', entry.id, payload, { vacationId })
        showOfflineToast({ description: t('offlineGespeichert') })
        setExpanded(false)
        setWeightStr('')
        setError(null)
        return
      }
      setError(t('netzwerkFehler'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="overflow-hidden rounded-lg border border-subtle">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between bg-muted/50 px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
      >
        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{entry.was}</span>
        <span className="flex items-center gap-2 shrink-0 ml-2">
          <span className="text-muted-foreground tabular-nums text-right whitespace-nowrap">
            {t('menge', { count: effectiveQty })}
          </span>
          <ChevronDown
            className={cn('h-4 w-4 text-muted-foreground transition-transform duration-200', expanded && 'rotate-180')}
            aria-hidden
          />
        </span>
      </button>

      <Aufklappen offen={expanded}>
        <div className="p-3 space-y-4 bg-card border-t border-subtle">
          <div>
            <Label htmlFor={`weight-${entry.id}`} className="text-xs text-muted-foreground mb-1.5 block">
              {t('gewichtStueck')}
            </Label>
            <WeightInput
              id={`weight-${entry.id}`}
              value={weightStr}
              onChange={(v) => {
                setWeightStr(v)
                setError(null)
              }}
              placeholder="0"
              className="max-w-[160px]"
            />
          </div>

          {!entry.is_temporaer && (
            <RadioGroup
              value={scope}
              onValueChange={(v) => setScope(v as PackEntryWeightScope)}
              className="space-y-3"
            >
              <div className="flex items-start gap-2">
                <RadioGroupItem value="packlist" id={`scope-packlist-${entry.id}`} className="mt-0.5" />
                <Label htmlFor={`scope-packlist-${entry.id}`} className="font-normal cursor-pointer">
                  {t('nurUrlaub')}
                </Label>
              </div>
              <div className="flex items-start gap-2">
                <RadioGroupItem value="equipment" id={`scope-equipment-${entry.id}`} className="mt-0.5" />
                <Label htmlFor={`scope-equipment-${entry.id}`} className="font-normal cursor-pointer">
                  {t('inAusruestung')}
                </Label>
              </div>
            </RadioGroup>
          )}

          {entry.is_temporaer && (
            <p className="text-xs text-muted-foreground">
              {t('temporaer')}
            </p>
          )}

          {totalWeight != null && (
            <p className="text-sm text-muted-foreground">
              {t.rich('gesamt', {
                total: formatWeight(totalWeight, 1),
                strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
              })}
              {' '}
              {isPersonBound && entry.personen_anzahl != null && entry.personen_anzahl > 0
                ? t('rechnungPersonen', {
                    qty: effectiveQty,
                    weight: formatWeight(parsedWeight!, 1),
                    persons: entry.personen_anzahl,
                  })
                : t('rechnung', { qty: effectiveQty, weight: formatWeight(parsedWeight!, 1) })}
            </p>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}

          <Button size="sm" onClick={handleSave} disabled={saving || parsedWeight == null || parsedWeight <= 0}>
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                {tc('saving')}
              </>
            ) : (
              tc('save')
            )}
          </Button>
        </div>
      </Aufklappen>
    </li>
  )
}

/** Einträge ohne Gewicht je Transportmittel; Gewicht direkt in der aufgeklappten Zeile nachtragen */
export function EintraegeOhneGewicht({
  entries,
  vacationId,
  onSaved,
}: {
  entries: PackStatusEntryOhneGewicht[]
  vacationId: string
  onSaved: (data: PackStatusData) => void
}) {
  const t = useTranslations('packStatus.list')
  const byTransport = new Map<string, PackStatusEntryOhneGewicht[]>()
  for (const e of entries) {
    const name = e.transport_name?.trim() || t('ohneTransport')
    byTransport.set(name, [...(byTransport.get(name) ?? []), e])
  }

  return (
    <section aria-label={t('titel')} className="min-w-0 space-y-3">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-bold text-brand-heading">{t('titel')}</h2>
          {entries.length > 0 && (
            <span className="shrink-0 text-[13px] text-muted-foreground">{t('anzahl', { count: entries.length })}</span>
          )}
        </div>
        {entries.length > 0 && <p className="text-[13px] text-muted-foreground">{t('beschreibung')}</p>}
      </div>
      <div className="space-y-5 rounded-xl border border-subtle bg-card p-4 shadow-sm">
        {entries.length === 0 && <p className="text-sm text-muted-foreground">{t('alleMitGewicht')}</p>}
        {[...byTransport].map(([name, items]) => (
          <div key={name}>
            <h3 className="mb-2 text-sm font-semibold">{name}</h3>
            <ul className="grid grid-cols-1 items-start gap-2 md:grid-cols-2 xl:grid-cols-3">
              {items.map((e) => (
                <MissingWeightEntryRow key={e.id} entry={e} vacationId={vacationId} onSaved={onSaved} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}
