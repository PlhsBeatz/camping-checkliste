'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { Rastplatz } from '@/lib/db/types'
import { type TravelLegPhase, type TravelSegment } from '@/lib/travel-segment'
import {
  ADAC_MAX_WAYPOINTS,
  GOOGLE_MAPS_MAX_WAYPOINTS_MOBILE,
  getRastplaetzeAlongSegment,
  openSegmentInAdacMaps,
  openSegmentInGoogleMaps,
  type SegmentRouteMatchOptions,
} from '@/lib/maps-export'
import { Button } from '@/components/ui/button'
import { ThumbsUp, ThumbsDown, ExternalLink, Route } from 'lucide-react'
import { useMerkmalLabel } from '@/hooks/use-merkmal-label'

export type { SegmentRouteMatchOptions }

export function defaultSegmentRastOpen(phase: TravelLegPhase): boolean {
  return phase === 'next'
}

export function resolveSegmentRastOpen(
  segmentId: string,
  phase: TravelLegPhase,
  overrides: Record<string, boolean>
): boolean {
  const override = overrides[segmentId]
  if (override !== undefined) return override
  return defaultSegmentRastOpen(phase)
}

export function getVisibleRastplaetzeForExpandedSegments(
  segments: TravelSegment[],
  rastplaetze: Rastplatz[],
  phases: Map<string, TravelLegPhase>,
  expandedOverrides: Record<string, boolean>,
  segmentRouteMatch: Map<string, SegmentRouteMatchOptions>
): Rastplatz[] {
  return [...getRastplaetzeBySegmentDeduped(
    segments,
    rastplaetze,
    phases,
    expandedOverrides,
    segmentRouteMatch
  ).values()].flat()
}

const SEGMENT_PHASE_PRIORITY: TravelLegPhase[] = ['next', 'future', 'past']

/**
 * Jeder Rastplatz höchstens einem sichtbaren Abschnitt zuordnen (Hin-/Rückfahrt teilen oft dieselbe Strecke).
 * Priorität: aktueller Abschnitt („next“) vor späteren und vergangenen.
 */
export function getRastplaetzeBySegmentDeduped(
  segments: TravelSegment[],
  rastplaetze: Rastplatz[],
  phases: Map<string, TravelLegPhase>,
  expandedOverrides: Record<string, boolean>,
  segmentRouteMatch: Map<string, SegmentRouteMatchOptions>
): Map<string, Rastplatz[]> {
  const bySegment = new Map<string, Rastplatz[]>()
  const usedIds = new Set<string>()

  for (const phase of SEGMENT_PHASE_PRIORITY) {
    for (const segment of segments) {
      if ((phases.get(segment.id) ?? 'future') !== phase) continue
      if (!resolveSegmentRastOpen(segment.id, phase, expandedOverrides)) continue
      const match = segmentRouteMatch.get(segment.id)
      const along = getRastplaetzeAlongSegment(segment, rastplaetze, match).filter(
        (r) => !usedIds.has(r.id)
      )
      if (along.length === 0) continue
      bySegment.set(segment.id, along)
      for (const r of along) usedIds.add(r.id)
    }
  }

  return bySegment
}

interface SegmentRastSuggestionsProps {
  segment: TravelSegment
  rastplaetze: Rastplatz[]
  routeMatch?: SegmentRouteMatchOptions
  /** Bereits gefilterte Liste (z. B. nach segmentübergreifender Deduplizierung). */
  rastplaetzeAlongRoute?: Rastplatz[]
}

export function SegmentRastSuggestions({
  segment,
  rastplaetze,
  routeMatch,
  rastplaetzeAlongRoute,
}: SegmentRastSuggestionsProps) {
  const t = useTranslations('rastplaetze.strecke')
  const merkmalLabel = useMerkmalLabel()
  const alongRoute = useMemo(
    () =>
      rastplaetzeAlongRoute ??
      getRastplaetzeAlongSegment(segment, rastplaetze, routeMatch),
    [rastplaetzeAlongRoute, routeMatch, rastplaetze, segment]
  )

  const empfehlungen = alongRoute.filter((r) => r.bewertung === 'empfehlung')
  const noGos = alongRoute.filter((r) => r.bewertung === 'no_go')

  if (alongRoute.length === 0) return null

  const openGoogleWithWaypoints = () => {
    openSegmentInGoogleMaps(
      segment,
      rastplaetze,
      GOOGLE_MAPS_MAX_WAYPOINTS_MOBILE,
      routeMatch?.encodedPolyline,
      routeMatch?.routeProvider
    )
  }

  const openAdacWithWaypoints = () => {
    openSegmentInAdacMaps(
      segment,
      rastplaetze,
      ADAC_MAX_WAYPOINTS,
      routeMatch?.encodedPolyline,
      routeMatch?.routeProvider
    )
  }

  // Bündig unter der Abschnittszeile. Bewusst anders als die Stations-Kacheln (weiß, Schatten, Thumb):
  // gestrichelter Rand wie eine Fahrbahnmarkierung, gedämpfte Fläche, kein Schatten → „unterwegs“
  return (
    <div className="mt-1 space-y-2 rounded-xl border border-dashed border-muted-foreground/40 bg-muted/50 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-brand-heading">
        <Route className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {t('title')}
      </p>
      <ul className="space-y-1.5">
        {empfehlungen.map((r) => (
          <li
            key={r.id}
            className="flex items-start gap-2 text-sm text-green-800 dark:text-green-400"
          >
            <ThumbsUp className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0">
              <span className="font-medium">{r.name}</span>
              {r.merkmale.length > 0 && (
                <span className="block text-xs text-muted-foreground">
                  {r.merkmale.slice(0, 3).map(merkmalLabel).join(' · ')}
                </span>
              )}
            </span>
          </li>
        ))}
        {noGos.map((r) => (
          <li key={r.id} className="flex items-start gap-2 text-sm text-destructive">
            <ThumbsDown className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 line-through">{r.name}</span>
            <span className="sr-only">{t('noGoSr')}</span>
          </li>
        ))}
      </ul>
      {empfehlungen.length > 0 && (
        <div className="space-y-1.5 border-t border-subtle pt-2">
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 bg-card hover:bg-muted"
              onClick={openGoogleWithWaypoints}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              {t('googleMaps')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 bg-card hover:bg-muted"
              onClick={openAdacWithWaypoints}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              {t('adac')}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {empfehlungen.length > GOOGLE_MAPS_MAX_WAYPOINTS_MOBILE
              ? t('zwischenzieleMax', { max: GOOGLE_MAPS_MAX_WAYPOINTS_MOBILE })
              : t('zwischenziele')}
          </p>
        </div>
      )}
    </div>
  )
}
