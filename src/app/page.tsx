'use client'

import { Suspense, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { HeuteHub } from '@/components/heute-hub'

function HomeRedirect() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const vacation = searchParams.get('vacation')
  const t = useTranslations('heute')

  useEffect(() => {
    if (!vacation) return
    const params = new URLSearchParams(searchParams.toString())
    router.replace(`/packliste?${params.toString()}`)
  }, [vacation, searchParams, router])

  if (vacation) {
    return (
      <p className="text-sm text-muted-foreground p-6 text-center">{t('redirectToPackliste')}</p>
    )
  }

  return <HeuteHub />
}

function LoadingFallback() {
  const t = useTranslations('common')
  return <p className="text-sm text-muted-foreground p-6 text-center">{t('loading')}</p>
}

export default function HomePage() {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <HomeRedirect />
    </Suspense>
  )
}
