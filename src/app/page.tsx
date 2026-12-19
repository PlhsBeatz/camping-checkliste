'use client'

import { Suspense, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import dynamic from 'next/dynamic'
import { HeuteHub } from '@/components/heute-hub'
import { useAuth } from '@/components/auth-provider'

// Katalog nur laden, wenn das Onboarding ansteht (#256)
const OnboardingDialog = dynamic(() => import('@/components/onboarding-dialog').then((m) => m.OnboardingDialog), {
  ssr: false,
})

function HomeRedirect() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const vacation = searchParams.get('vacation')
  const t = useTranslations('heute')
  const onboardingOffen = !!useAuth().user?.onboarding_offen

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

  return (
    <>
      <HeuteHub />
      {onboardingOffen && <OnboardingDialog />}
    </>
  )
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
