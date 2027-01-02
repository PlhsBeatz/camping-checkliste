'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import {
  CalendarPlus,
  Lightbulb,
  MapPinned,
  PackagePlus,
  Tent,
} from 'lucide-react'
import { useAuth } from '@/components/auth-provider'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { ListTile } from '@/components/list-tile'
import { BrandSpinner } from '@/components/brand-spinner'
import { cn } from '@/lib/utils'
import {
  buildShareDestinationHref,
  parseSharePayload,
  pickHighlightedKind,
  scoreShareTargets,
  type SharePayloadInput,
  type ShareTargetKind,
} from '@/lib/share-target'

const ZIEL_ICON: Record<ShareTargetKind, typeof Tent> = {
  campingplatz: Tent,
  rastplatz: MapPinned,
  ausruestung: PackagePlus,
  optimierung: Lightbulb,
  buchung: CalendarPlus,
}

export function ShareTargetChooser({ payload }: { payload: SharePayloadInput }) {
  const t = useTranslations('allgemein.shareTarget')
  const tc = useTranslations('common')
  const router = useRouter()
  const { loading, canAccessConfig, canWriteOptimierung } = useAuth()
  const [navigating, setNavigating] = useState<ShareTargetKind | null>(null)

  const parsed = useMemo(() => parseSharePayload(payload), [payload])
  const scores = useMemo(() => scoreShareTargets(parsed), [parsed])

  const allowed = useMemo(() => {
    const set = new Set<ShareTargetKind>()
    if (canAccessConfig) {
      set.add('campingplatz')
      set.add('rastplatz')
      set.add('ausruestung')
      set.add('buchung')
    }
    if (canWriteOptimierung) set.add('optimierung')
    return set
  }, [canAccessConfig, canWriteOptimierung])

  const highlighted = useMemo(
    () => pickHighlightedKind(scores, allowed),
    [scores, allowed]
  )

  const scoreByKind = useMemo(() => {
    const map = new Map<ShareTargetKind, (typeof scores)[number]>()
    for (const s of scores) map.set(s.kind, s)
    return map
  }, [scores])

  const visibleKinds = useMemo(
    () =>
      (Object.keys(ZIEL_ICON) as ShareTargetKind[]).filter((k) => allowed.has(k)),
    [allowed]
  )

  const previewLines = useMemo(() => {
    const lines: string[] = []
    if (parsed.suggestedName) lines.push(parsed.suggestedName)
    if (parsed.primaryUrl) lines.push(parsed.primaryUrl)
    else if (parsed.text && parsed.text !== parsed.suggestedName) {
      lines.push(parsed.text.slice(0, 160) + (parsed.text.length > 160 ? '…' : ''))
    }
    return lines
  }, [parsed])

  const onSelect = (kind: ShareTargetKind) => {
    setNavigating(kind)
    router.push(buildShareDestinationHref(kind, parsed))
  }

  if (loading) {
    return (
      <PageShell>
        <BrandSpinner label={tc('pageLoading')} />
      </PageShell>
    )
  }

  return (
    <PageShell rahmen containerClassName="space-y-6">
      <PageHeader
        title={t('titel')}
        subtitle={t('untertitel')}
      />

      {previewLines.length > 0 ? (
        <div className="rounded-xl border border-subtle bg-muted/40 px-4 py-3 text-sm space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t('geteilt')}
          </p>
          {previewLines.map((line) => (
            <p key={line} className="break-words text-foreground/90">
              {line}
            </p>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('keinInhalt')}
        </p>
      )}

      {visibleKinds.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('keineBerechtigung')}
        </p>
      ) : (
        <ul className="space-y-2">
          {visibleKinds.map((kind) => {
            const Icon = ZIEL_ICON[kind]
            const score = scoreByKind.get(kind)
            const isHighlight = highlighted === kind
            const reason = score?.reasons[0]
            const busy = navigating === kind

            return (
              <li key={kind}>
                <ListTile asChild>
                  <button
                    type="button"
                    onClick={() => onSelect(kind)}
                    disabled={navigating != null}
                    className={cn(
                      'flex w-full items-start gap-3 text-left transition-colors',
                      'hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                      isHighlight && 'ring-2 ring-primary/40 bg-brand-muted/40',
                      navigating != null && navigating !== kind && 'opacity-50'
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                        isHighlight ? 'bg-brand text-white' : 'bg-muted text-brand-heading'
                      )}
                    >
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-brand-heading">{t(`ziele.${kind}.titel`)}</span>
                        {isHighlight ? (
                          <span className="text-xs font-medium text-primary">{t('vorschlag')}</span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">
                        {t(`ziele.${kind}.beschreibung`)}
                      </span>
                      {isHighlight && reason ? (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {reason}
                        </span>
                      ) : null}
                      {busy ? (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {t('oeffne')}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </ListTile>
              </li>
            )
          })}
        </ul>
      )}
    </PageShell>
  )
}
