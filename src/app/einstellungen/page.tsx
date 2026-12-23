'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { ListSkeleton } from '@/components/list-skeleton'
import { ConfigSubnav } from '@/components/config-subnav'
import { SETTINGS_DEFAULT_HREF } from '@/lib/settings-navigation'

const DESKTOP_MQ = '(min-width: 1024px)'

export default function EinstellungenPage() {
  const tc = useTranslations('common')
  const router = useRouter()

  // Am PC steht die Navigation immer daneben – dort direkt zur ersten Seite
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_MQ)
    const apply = () => {
      if (mq.matches) router.replace(SETTINGS_DEFAULT_HREF)
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [router])

  return (
    <ConfigPageLayout requireConfig={false}>
      <div className="lg:hidden">
        <ConfigSubnav />
      </div>
      <div className="hidden lg:block">
        <ListSkeleton label={tc('laedt')} />
      </div>
    </ConfigPageLayout>
  )
}
