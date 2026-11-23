'use client'

/**
 * Kopf der Packliste (#245): Urlaubstitel und Zeitraum, Packprofil-Avatar,
 * GPS-Hinweis im Reisemodus und Rastplatz-Empfehlung in der Nähe.
 */
import { useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { MoreVertical, Navigation, Printer, Share2, Users } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { PacklisteShareDialog } from '@/components/packliste-share-dialog'
import type { Mitreisender, Rastplatz, Vacation } from '@/lib/db/types'

export type PacklisteHeaderProps = {
  vacation: Vacation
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
  /** Teilen-Links verwalten (nur Admins) */
  canShare?: boolean
}

function formatDistance(km: number): string {
  return String(km >= 10 ? Math.round(km) : Math.round(km * 10) / 10)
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
  canShare = false,
}: PacklisteHeaderProps) {
  const [shareOpen, setShareOpen] = useState(false)
  return (
    <div className="flex-shrink-0 z-20 bg-card min-w-0">
      <PageHeader
        sticky={false}
        className="py-3 px-4"
        title={vacation.titel}
        subtitle={
          <>
            {new Date(vacation.startdatum).toLocaleDateString('de-DE')} -{' '}
            {new Date(vacation.enddatum).toLocaleDateString('de-DE')}
          </>
        }
        actions={
          <div className="flex items-center gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10"
                  aria-label="Weitere Aktionen"
                >
                  <MoreVertical className="h-5 w-5" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link href={`/packliste/druck?urlaub=${encodeURIComponent(vacation.id)}`}>
                    <Printer className="h-4 w-4 mr-2" aria-hidden />
                    Drucken / PDF
                  </Link>
                </DropdownMenuItem>
                {canShare && (
                  <DropdownMenuItem onSelect={() => setShareOpen(true)}>
                    <Share2 className="h-4 w-4 mr-2" aria-hidden />
                    Nur-Lese-Link teilen
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {showProfileButton ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex-shrink-0 p-0 border-0 bg-transparent cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 rounded-full"
                aria-label="Packprofil"
              >
                <div
                  className="h-8 w-8 rounded-full text-white flex items-center justify-center text-xs font-bold bg-primary"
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
                    <Users className="h-4 w-4" />
                  )}
                </div>
              </button>
            ) : null}
          </div>
        }
      />

      {canShare && (
        <PacklisteShareDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          vacationId={vacation.id}
        />
      )}

      {gpsError && (
        <div className="px-4 pb-2 border-b border-border/60">
          <span className="text-xs text-destructive">{gpsError}</span>
        </div>
      )}

      {nearbyEmpfehlung && (
        <div className="mx-4 mb-2 p-2 rounded-lg bg-green-50 border border-green-200 text-sm flex items-center gap-2">
          <Navigation className="h-4 w-4 text-green-700 shrink-0" />
          <span className="truncate">
            Empfehlung
            {nearbyDistanceKm != null ? ` in ca. ${formatDistance(nearbyDistanceKm)} km` : ''}:{' '}
            <strong>{nearbyEmpfehlung.name}</strong>
          </span>
        </div>
      )}
    </div>
  )
}
