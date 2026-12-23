'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth-provider'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { BrandSpinner } from '@/components/brand-spinner'
import { CardGridSkeleton } from '@/components/list-skeleton'
import type { VerbrauchMedium, VerbrauchMessung } from '@/lib/db/verbrauch'
import { VerbrauchMessungSection } from '@/components/verbrauch/verbrauch-messung-section'
import { VerbrauchUebersichtKarten } from '@/components/verbrauch/verbrauch-uebersicht-karten'
import { useOfflineApiQuery } from '@/hooks/use-offline-api-query'
import { useVacationsQuery } from '@/hooks/use-stammdaten-queries'
import { queryKeys } from '@/lib/query-keys'
import {
  getCachedVerbrauchMessungen,
  getCachedVerbrauchMedien,
} from '@/lib/offline-sync'
import {
  cacheVerbrauchMessungen,
  cacheVerbrauchMedien,
} from '@/lib/offline-db'

function VerbrauchPageContent() {
  const t = useTranslations('verbrauch')
  const tCommon = useTranslations('common')
  const router = useRouter()
  const searchParams = useSearchParams()
  const mediumParam = searchParams.get('medium')?.trim() || ''
  const { canReadWartung, canWriteWartung, canAccessConfig, loading: authLoading } = useAuth()
  const queryEnabled = !authLoading && canReadWartung
  const medienQuery = useOfflineApiQuery<VerbrauchMedium[]>({
    queryKey: queryKeys.verbrauchMedien.active,
    url: '/api/verbrauch-medien?active=1',
    init: { cache: 'no-store' },
    cacheBust: true,
    cacheWrite: cacheVerbrauchMedien,
    cacheRead: getCachedVerbrauchMedien,
    empty: [],
    enabled: queryEnabled,
  })
  const messungenQuery = useOfflineApiQuery<VerbrauchMessung[]>({
    queryKey: queryKeys.verbrauchMessungen.list,
    url: '/api/verbrauch-messungen',
    init: { cache: 'no-store' },
    cacheBust: true,
    cacheWrite: cacheVerbrauchMessungen,
    cacheRead: getCachedVerbrauchMessungen,
    empty: [],
    enabled: queryEnabled,
  })
  const vacationsQuery = useVacationsQuery({ enabled: queryEnabled })
  const medien = medienQuery.data
  const messungen = messungenQuery.data
  const vacations = vacationsQuery.data
  const setMessungen = messungenQuery.setData
  const loading = medienQuery.isPending || messungenQuery.isPending
  const [activeMediumKey, setActiveMediumKey] = useState<string>('')
  const appliedMediumParamRef = useRef<string | null>(null)

  const activeMedien = useMemo(() => medien.filter((m) => m.ist_aktiv), [medien])

  const activeMedium = useMemo(
    () => activeMedien.find((m) => m.schluessel === activeMediumKey) ?? null,
    [activeMedien, activeMediumKey]
  )

  const selectMedium = useCallback(
    (schluessel: string) => {
      setActiveMediumKey(schluessel)
      appliedMediumParamRef.current = schluessel
      const params = new URLSearchParams(searchParams.toString())
      if (schluessel) params.set('medium', schluessel)
      else params.delete('medium')
      const qs = params.toString()
      router.replace(qs ? `/tools/verbrauch?${qs}` : '/tools/verbrauch', { scroll: false })
    },
    [router, searchParams]
  )

  useEffect(() => {
    if (authLoading) return
    if (!canReadWartung) {
      router.replace('/')
    }
  }, [authLoading, canReadWartung, router])

  const upsertMessung = useCallback((item: VerbrauchMessung) => {
    setMessungen((prev) => {
      const next = [item, ...prev.filter((m) => m.id !== item.id)].sort((a, b) => {
        const da = a.messdatum_ende || a.messdatum_start || a.created_at
        const db = b.messdatum_ende || b.messdatum_start || b.created_at
        return db.localeCompare(da)
      })
      void cacheVerbrauchMessungen(next)
      return next
    })
  }, [setMessungen])

  const removeMessung = useCallback((id: string) => {
    setMessungen((prev) => {
      const next = prev.filter((m) => m.id !== id)
      void cacheVerbrauchMessungen(next)
      return next
    })
  }, [setMessungen])

  const refetchMedien = medienQuery.refetch
  const refetchMessungen = messungenQuery.refetch
  const refetchVacations = vacationsQuery.refetch
  const load = useCallback(async () => {
    await Promise.all([refetchMedien(), refetchMessungen(), refetchVacations()])
  }, [refetchMedien, refetchMessungen, refetchVacations])

  useEffect(() => {
    if (activeMedien.length === 0) {
      setActiveMediumKey('')
      return
    }
    if (
      mediumParam &&
      activeMedien.some((m) => m.schluessel === mediumParam) &&
      appliedMediumParamRef.current !== mediumParam
    ) {
      appliedMediumParamRef.current = mediumParam
      setActiveMediumKey(mediumParam)
      return
    }
    if (!activeMediumKey || !activeMedien.some((m) => m.schluessel === activeMediumKey)) {
      const first = activeMedien[0]
      if (first) setActiveMediumKey(first.schluessel)
    }
  }, [activeMedien, activeMediumKey, mediumParam])

  if (authLoading || !canReadWartung) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground text-sm">{tCommon('pageLoading')}</p>
      </div>
    )
  }

  return (
    <PageShell rahmen containerClassName="space-y-4">
      <PageHeader title={t('title')} />

      {loading ? (
        <CardGridSkeleton cards={3} label={t('loading')} />
      ) : activeMedien.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center space-y-3">
          <p className="text-muted-foreground">
            {t('noMedien')}
          </p>
          {canAccessConfig && (
            <Button asChild variant="outline">
              <Link href="/einstellungen/verbrauch-medien">{t('toMedien')}</Link>
            </Button>
          )}
        </div>
      ) : (
        <>
          <VerbrauchUebersichtKarten
            medien={activeMedien}
            messungen={messungen}
            activeSchluessel={activeMediumKey}
            onSelect={selectMedium}
          />

          {activeMedium && (
            <VerbrauchMessungSection
              medium={activeMedium}
              messungen={messungen}
              vacations={vacations}
              canAdmin={canWriteWartung}
              onMessungCreated={upsertMessung}
              onMessungUpdated={upsertMessung}
              onMessungDeleted={removeMessung}
              onRefresh={() => void load()}
            />
          )}
        </>
      )}
    </PageShell>
  )
}

export default function VerbrauchPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <BrandSpinner bare />
        </div>
      }
    >
      <VerbrauchPageContent />
    </Suspense>
  )
}
