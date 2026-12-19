'use client'

import { Suspense, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'

function BuchungImportRedirectInner() {
  const t = useTranslations('buchung')
  const router = useRouter()
  const searchParams = useSearchParams()

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('bookingImport', '1')
    router.replace(`/urlaube?${params.toString()}`)
  }, [router, searchParams])

  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
      {t('weiterleitung')}
    </div>
  )
}

function BuchungImportLoadingFallback() {
  const tc = useTranslations('common')
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
      {tc('loading')}
    </div>
  )
}

export default function BuchungImportRedirectPage() {
  return (
    <Suspense fallback={<BuchungImportLoadingFallback />}>
      <BuchungImportRedirectInner />
    </Suspense>
  )
}
