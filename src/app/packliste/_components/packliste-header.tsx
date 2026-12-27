'use client'

import { useTranslations } from 'next-intl'
/**
 * Kopf der Packliste (#245): Urlaubstitel und Zeitraum, Packprofil-Avatar,
 * GPS-Hinweis im Reisemodus und Rastplatz-Empfehlung in der Nähe.
 */
import type { CSSProperties } from 'react'
import Link from 'next/link'
import { CircleHelp, MoreVertical, Navigation, Printer, Users } from 'lucide-react'
import { KopfzeileSkeleton } from '@/components/list-skeleton'
import { PageHeader } from '@/components/page-header'
import { RAHMEN_BREITE } from '@/components/page-shell'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Mitreisender, Rastplatz, Vacation } from '@/lib/db/types'
import { formatDate, formatNumber } from '@/lib/i18n/format'
import { HILFE_ZIELE } from '@/lib/hilfe/ziele'
import { cn } from '@/lib/utils'

export type PacklisteHeaderProps = {
  /** Ohne Urlaub (noch nicht geladen) stehen nur Titel und Platzhalter */
  vacation: Vacation | null
  /** Profil-Button nur, wenn die Packliste Einträge hat */
  showProfileButton: boolean
  onOpenSettings: () => void
  selectedPackProfile: string | null
  selectedProfileMitreisender: Mitreisender | null | undefined
  /** Avatar-Stil des gewählten Profils (Farbe), sonst Brand-Grün */
  profileAvatarStyle?: CSSProperties
  profileInitials: string | null
  gpsError: string | null
  nearbyEmpfehlung: Rastplatz | null | undefined
  nearbyDistanceKm: number | null | undefined
}

function formatDistance(km: number): string {
  return formatNumber(km >= 10 ? Math.round(km) : Math.round(km * 10) / 10)
}

export function PacklisteHeader({
  vacation,
  showProfileButton,
  onOpenSettings,
  selectedPackProfile,
  selectedProfileMitreisender,
  profileAvatarStyle,
  profileInitials,
  gpsError,
  nearbyEmpfehlung,
  nearbyDistanceKm,
}: PacklisteHeaderProps) {
  const t = useTranslations('packliste.header')
  const tPage = useTranslations('packliste.page')
  const tc = useTranslations('common')
  const tp = useTranslations('print')
  const tHilfe = useTranslations('hilfe')
  return (
    <div className="flex-shrink-0 z-20 bg-card min-w-0">
      <PageHeader
        sticky={false}
        className="py-3 px-4 lg:px-8 lg:pt-6"
        title={vacation?.titel ?? tPage('fallbackTitle')}
        subtitle={
          vacation ? (
            <>
              {formatDate(new Date(vacation.startdatum))} -{' '}
              {formatDate(new Date(vacation.enddatum))}
            </>
          ) : (
            <KopfzeileSkeleton />
          )
        }
        actions={
          <div className="flex items-center gap-1.5">
            {vacation ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10"
                    aria-label={tc('moreActions')}
                  >
                    <MoreVertical className="h-5 w-5" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link href={`/packliste/druck?urlaub=${encodeURIComponent(vacation.id)}`}>
                      <Printer className="h-4 w-4 mr-2" aria-hidden />
                      {tp('print')}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href={HILFE_ZIELE.packliste} prefetch={false}>
                      <CircleHelp className="h-4 w-4 mr-2" aria-hidden />
                      {tHilfe('titel')}
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            {showProfileButton ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className={cn(
                  'flex-shrink-0 p-0 border-0 bg-transparent cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 xl:hidden',
                  selectedPackProfile ? 'rounded-full' : 'rounded-lg'
                )}
                aria-label={t('profile')}
              >
                <div
                  className={cn(
                    'h-9 w-9 text-white flex items-center justify-center text-xs font-bold bg-primary',
                    // Wie im Packprofil: „Alle“ eckig, Personen rund
                    selectedPackProfile ? 'rounded-full' : 'rounded-lg'
                  )}
                  style={
                    selectedPackProfile && selectedProfileMitreisender
                      ? profileAvatarStyle
                      : undefined
                  }
                >
                  {selectedPackProfile ? (
                    selectedProfileMitreisender ? (
                      profileInitials
                    ) : (
                      <span
                        className="inline-block h-3 w-3 rounded-full bg-white/40 animate-pulse"
                        aria-hidden
                      />
                    )
                  ) : (
                    <Users className="h-5 w-5" />
                  )}
                </div>
              </button>
            ) : null}
          </div>
        }
      />

      {gpsError && (
        <div className="px-4 lg:px-8 pb-2 border-b border-border/60">
          <span className="text-xs text-destructive">{gpsError}</span>
        </div>
      )}

      {nearbyEmpfehlung && (
        <div className="px-4 pb-2 lg:px-8">
        <div className={cn('p-2 rounded-lg bg-green-50 border border-green-200 text-sm flex items-center gap-2', RAHMEN_BREITE)}>
          <Navigation className="h-4 w-4 text-green-700 shrink-0" />
          <span className="truncate">
            {t.rich('recommendation', {
              distance:
                nearbyDistanceKm != null ? t('distance', { km: formatDistance(nearbyDistanceKm) }) : '',
              name: nearbyEmpfehlung.name,
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </span>
        </div>
        </div>
      )}
    </div>
  )
}
