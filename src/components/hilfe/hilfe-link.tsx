'use client'

import Link from 'next/link'
import { CircleHelp } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { HILFE_ZIELE, type HilfeThema } from '@/lib/hilfe/ziele'

/** Fragezeichen im Seitenkopf: öffnet den Handbuch-Abschnitt zum aktuellen Bereich */
export function HilfeLink({ thema }: { thema: HilfeThema }) {
  const t = useTranslations('hilfe')
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className="h-9 w-9 shrink-0 rounded-full text-muted-foreground hover:bg-muted"
    >
      <Link href={HILFE_ZIELE[thema]} prefetch={false} aria-label={t('zumBereich')} title={t('zumBereich')}>
        <CircleHelp className="h-5 w-5" aria-hidden />
      </Link>
    </Button>
  )
}
