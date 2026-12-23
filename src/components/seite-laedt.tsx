import type { ReactNode } from 'react'
import { PageHeader } from '@/components/page-header'
import { PageShell } from '@/components/page-shell'

/**
 * Seite beim Öffnen (Suspense-Fallback, Rechteprüfung): Navigation und Seitenkopf stehen sofort,
 * darunter dasselbe Skeleton wie beim Laden der Daten – kein zentrierter Text davor.
 */
export function SeiteLaedt({
  title,
  subtitle,
  containerClassName = 'space-y-6',
  children,
}: {
  title: string
  subtitle?: ReactNode
  containerClassName?: string
  children: ReactNode
}) {
  return (
    <PageShell rahmen containerClassName={containerClassName}>
      <PageHeader title={title} subtitle={subtitle} />
      {children}
    </PageShell>
  )
}
