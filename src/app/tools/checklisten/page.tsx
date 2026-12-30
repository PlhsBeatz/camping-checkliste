'use client'

import { Suspense, useState, useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { PageShell, RAHMEN_BREITE } from '@/components/page-shell'
import { PageHeader, seitenkopfKlassen } from '@/components/page-header'
import {
  ChecklistenTool,
  type ChecklistenHeaderContext,
} from '@/components/checklisten-tool'
import { ChecklistenSkeleton } from '@/components/checklisten-skeleton'
import { cn } from '@/lib/utils'

export default function ChecklistenPage() {
  const t = useTranslations('checklisten')
  const headerTrailingRef = useRef<HTMLDivElement>(null)
  const [headerContext, setHeaderContext] = useState<ChecklistenHeaderContext>({
    subtitle: null,
    progress: null,
  })

  const onHeaderContextChange = useCallback((ctx: ChecklistenHeaderContext) => {
    setHeaderContext(prev => {
      if (
        prev.subtitle === ctx.subtitle &&
        prev.progress?.done === ctx.progress?.done &&
        prev.progress?.total === ctx.progress?.total
      ) {
        return prev
      }
      return ctx
    })
  }, [])

  const progressPct =
    headerContext.progress && headerContext.progress.total > 0
      ? Math.round(
          (headerContext.progress.done / headerContext.progress.total) * 100
        )
      : 0

  return (
    <PageShell rahmen containerClassName="flex flex-col gap-0">
      <div data-page-header className={seitenkopfKlassen(true)}>
        <PageHeader
          sticky={false}
          title={t('title')}
          hilfe="checklisten"
          subtitle={headerContext.subtitle ?? undefined}
          actions={
            <div
              ref={headerTrailingRef}
              className="flex shrink-0 items-center justify-end min-h-9"
            />
          }
        />
        {headerContext.progress && headerContext.progress.total > 0 ? (
          <div className={cn('mt-3 space-y-2 px-1', RAHMEN_BREITE)}>
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0 h-2.5 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary transition-[width] duration-[250ms] ease-out motion-reduce:transition-none"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="text-xs font-medium text-muted-foreground flex-shrink-0">
                {t('percentShort', { percent: progressPct })}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      <Suspense
        fallback={<ChecklistenSkeleton label={t('loading')} />}
      >
        <ChecklistenTool
          onHeaderContextChange={onHeaderContextChange}
          headerTrailingRef={headerTrailingRef}
        />
      </Suspense>
    </PageShell>
  )
}
