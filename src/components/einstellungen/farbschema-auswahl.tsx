'use client'

import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { useTranslations } from 'next-intl'
import { Monitor, Moon, Sun } from 'lucide-react'
import { SegmentAuswahl } from '@/components/einstellungen/segment-auswahl'

/** Hell, Dunkel oder System (#522). */
export function FarbschemaAuswahl(aria: { 'aria-labelledby': string; 'aria-describedby': string }) {
  const t = useTranslations('theme')
  const { theme, setTheme } = useTheme()
  // Das gespeicherte Farbschema kennt nur der Browser
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <SegmentAuswahl
      {...aria}
      optionen={[
        { value: 'light', label: t('light'), icon: Sun },
        { value: 'dark', label: t('dark'), icon: Moon },
        { value: 'system', label: t('system'), icon: Monitor },
      ]}
      wert={mounted ? (theme ?? 'light') : null}
      onWertChange={setTheme}
    />
  )
}
