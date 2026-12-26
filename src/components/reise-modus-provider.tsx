'use client'

import {
  createContext,
  useContext,
  useEffect,
  type ReactNode,
} from 'react'
import { useTranslations } from 'next-intl'
import type { Rastplatz } from '@/lib/db/types'
import type { RastGrund } from '@/lib/rast-vorschlag'
import { useAuth, useModulAktiv } from '@/components/auth-provider'
import { ReiseRastPanel } from '@/components/reise-rast-panel'
import { useReiseModus, type ReiseModusState } from '@/hooks/use-reise-modus'
import { useAppCalendarDay } from '@/hooks/use-app-calendar-day'
import { useRastVorschlag } from '@/hooks/use-rast-vorschlag'
import { useReiseDaten } from '@/hooks/use-reise-daten'
import { useReiseRoutePolylines } from '@/hooks/use-reise-route-polylines'
import { useUserReiseGpsSettings } from '@/hooks/use-user-reise-gps-settings'
import { useVerbrauchEndstandHomeAlert } from '@/hooks/use-verbrauch-endstand-home-alert'
import { usePushSubscribe } from '@/hooks/use-push-subscribe'
import { useUserPushSettings } from '@/hooks/use-user-push-settings'
import { canReceiveVerbrauchEndstandPush } from '@/lib/push-settings'
import { toast } from 'sonner'

export type ReiseModusContextValue = ReiseModusState & {
  /** Warum gerade (k)ein Rastplatz vorgeschlagen wird (Diagnose) */
  rastGrund: RastGrund
  /** Abschnitte mit geladener Fahrstrecke; ohne gilt die Luftlinie */
  strecken: { gesamt: number; geladen: number }
  /** Reisetag und Berechtigung: Knopf „Ich mache gerade Rast“ anbieten */
  kannRastErfassen: boolean
  rastErfassen: () => void
}

const ReiseModusContext = createContext<ReiseModusContextValue | null>(null)

export function useReiseModusContext(): ReiseModusContextValue {
  const value = useContext(ReiseModusContext)
  if (!value) {
    throw new Error('useReiseModusContext nur innerhalb von ReiseModusProvider')
  }
  return value
}

/**
 * GPS-Reise-Modus für die ganze App.
 * Früher lief die Rast-Erkennung nur auf der Packliste. Der Startbildschirm ist
 * inzwischen der Heute-Hub – ohne diesen Provider kam der Vorschlag beim Öffnen nicht.
 */
export function ReiseModusProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('rastplaetze.reisePanel')
  const { user, canAccessConfig } = useAuth()
  const rastplaetzeAn = useModulAktiv('rastplaetze')
  const heute = useAppCalendarDay()
  const userId = user?.id ?? null
  const { vacations, stays, homeCoords } = useReiseDaten(userId, heute)
  const polylines = useReiseRoutePolylines(userId, stays, homeCoords)
  const { mode: gpsMode } = useUserReiseGpsSettings()
  const reiseModus = useReiseModus(vacations, stays, homeCoords, gpsMode, polylines)
  const pushSubscribe = usePushSubscribe()
  const { settings: pushSettings } = useUserPushSettings(pushSubscribe.subscribed)
  const endstandPushEnabled =
    pushSettings != null &&
    canReceiveVerbrauchEndstandPush(pushSettings, pushSubscribe.subscribed)

  useVerbrauchEndstandHomeAlert({
    enabled: reiseModus.featureActive && endstandPushEnabled,
    position: reiseModus.position,
    homeCoords,
    activeSegment: reiseModus.activeSegment,
    vacationId: reiseModus.relevantVacation?.id ?? null,
    isStationary: reiseModus.isStationary,
  })

  const gpsVerweigert = reiseModus.gpsError === 'Standort verweigert'
  const rast = useRastVorschlag({
    modulAn: rastplaetzeAn,
    darfSpeichern: canAccessConfig,
    reisetag: reiseModus.isTravelContext,
    gpsAn: reiseModus.enabled,
    verweigert: gpsVerweigert,
    position: reiseModus.position,
    zuUngenau: reiseModus.messung.t != null,
    halt: reiseModus.halt,
    anStrecke: reiseModus.canCaptureRast,
  })

  useEffect(() => {
    if (!reiseModus.featureActive || !gpsVerweigert) return
    toast.error(t('standortVerweigert'))
  }, [reiseModus.featureActive, gpsVerweigert, t])

  const wert: ReiseModusContextValue = {
    ...reiseModus,
    rastGrund: rast.grund,
    strecken: {
      gesamt: reiseModus.segments.length,
      geladen: reiseModus.segments.filter((s) => polylines.get(s.id)?.polylines.length).length,
    },
    kannRastErfassen: canAccessConfig && rastplaetzeAn && reiseModus.isTravelContext,
    rastErfassen: () => void rast.manuellStarten(),
  }
  const panel = rast.manuell ?? rast.vorschlag

  return (
    <ReiseModusContext.Provider value={wert}>
      {children}
      {panel && (
        <ReiseRastPanel
          key={rast.manuell ? 'manuell' : rast.vorschlag?.schluessel}
          status={rast.manuell?.status ?? 'fertig'}
          manuell={rast.manuell != null}
          places={panel.orte}
          vacationId={reiseModus.relevantVacation?.id ?? null}
          onErneut={() => void rast.manuellStarten()}
          onDismiss={() => rast.erledigt(panel.ort)}
          onSaved={(saved: Rastplatz) => {
            window.dispatchEvent(new CustomEvent('rastplatz-saved', { detail: saved }))
          }}
        />
      )}
    </ReiseModusContext.Provider>
  )
}
