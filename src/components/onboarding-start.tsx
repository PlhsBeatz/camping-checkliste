'use client'

import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/components/auth-provider'
import { useStartseite } from '@/hooks/use-startseite'
import { STARTSEITEN } from '@/lib/startseite'

// Katalog nur laden, wenn das Onboarding ansteht (#256)
const OnboardingDialog = dynamic(() => import('@/components/onboarding-dialog').then((m) => m.OnboardingDialog), {
  ssr: false,
})

/** Einführung auf „Heute“ und auf der gewählten Startseite (#525). */
export function OnboardingStart() {
  const offen = !!useAuth().user?.onboarding_offen
  const pathname = usePathname()
  const [startseite] = useStartseite()
  if (!offen || (pathname !== '/' && pathname !== STARTSEITEN[startseite])) return null
  return <OnboardingDialog />
}
