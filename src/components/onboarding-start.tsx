'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth-provider'
import { useStartseite } from '@/hooks/use-startseite'
import { einrichtungSpaeterGemerkt } from '@/lib/einrichtung-spaeter'
import { STARTSEITEN } from '@/lib/startseite'

/**
 * Öffnet den Einrichtungsassistenten von „Heute“ und der gewählten Startseite aus (#525), solange das Team
 * nicht eingerichtet ist. Offline nicht: Der Assistent braucht den Server.
 */
export function OnboardingStart() {
  const { user } = useAuth()
  const pathname = usePathname()
  const router = useRouter()
  const [startseite] = useStartseite()
  const faellig =
    !!user?.onboarding_offen &&
    (pathname === '/' || pathname === STARTSEITEN[startseite]) &&
    navigator.onLine &&
    !einrichtungSpaeterGemerkt(user.mandant?.id)

  useEffect(() => {
    if (faellig) router.replace('/einrichtung')
  }, [faellig, router])

  // Leere Fläche statt kurz aufblitzender Startseite
  return faellig ? <div className="fixed inset-0 z-50 bg-background" /> : null
}
