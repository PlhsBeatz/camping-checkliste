'use client'

import { ZeilenSkeleton } from '@/components/list-skeleton'
import { apiFehlertext } from '@/lib/api-fehlertext'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import type { ApiResponse } from '@/lib/api-types'
import { APP_BUILD_ID, APP_VERSION, formatAppVersionLabel } from '@/lib/app-version'
import type {
  AppReleaseInfo,
  RoadmapIssue,
  RoadmapPayload,
  RoadmapVersion,
} from '@/lib/github-feedback'
import { useQuery } from '@tanstack/react-query'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import {
  FeedbackStatusBadge,
  FeedbackTypeLabel,
} from '@/components/feedback-status-badge'
import { ReleaseMarkdown } from '@/components/release-markdown'
import { DataSourcesCard } from '@/components/data-sources-card'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/i18n/format'

type ReleasesPagePayload = {
  appVersion: string
  appVersionNormalized: string
  current: AppReleaseInfo | null
  releases: AppReleaseInfo[]
  page: number
  perPage: number
  hasMore: boolean
  /** Übersicht aller Versionen (CHANGELOG.md, #358) */
  changelogUrl?: string
}

type ReleaseView = 'detail' | 'list'

const EMPTY_ROADMAP: RoadmapPayload = { upcoming: [], unscheduled: [], lastReleased: null }

function formatPublishedAt(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return formatDate(d, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

function mergeReleases(existing: AppReleaseInfo[], incoming: AppReleaseInfo[]): AppReleaseInfo[] {
  const map = new Map<string, AppReleaseInfo>()
  for (const r of existing) map.set(r.tag, r)
  for (const r of incoming) map.set(r.tag, r)
  return [...map.values()]
}

function RoadmapItemList({ items }: { items: RoadmapIssue[] }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li
          key={item.issueNumber}
          className="flex flex-col gap-1 border-b border-border last:border-0 pb-3 last:pb-0"
        >
          <div className="flex flex-wrap items-center gap-2">
            <FeedbackStatusBadge status={item.status} label={item.statusLabel} />
            <FeedbackTypeLabel type={item.type} />
          </div>
          <p className="text-sm font-medium text-foreground">{item.title}</p>
        </li>
      ))}
    </ul>
  )
}

function RoadmapVersionSection({ version }: { version: RoadmapVersion }) {
  const t = useTranslations('appInfos')
  const total = version.openIssues + version.closedIssues
  const due = formatPublishedAt(version.dueOn)
  return (
    <div className="space-y-3">
      <div className="space-y-0.5">
        <h3 className="text-sm font-semibold text-brand-heading tabular-nums">
          {t('versionHeading', { version: version.version })}
        </h3>
        <p className="text-xs text-muted-foreground">
          {[
            due ? t('plannedUntil', { date: due }) : null,
            total > 0 ? t('progress', { closed: version.closedIssues, total }) : null,
          ]
            .filter(Boolean)
            .join(' · ') || t('inPlanning')}
        </p>
        {version.description ? (
          <p className="text-sm text-muted-foreground">{version.description}</p>
        ) : null}
      </div>
      {version.items.length > 0 ? (
        <RoadmapItemList items={version.items} />
      ) : (
        <p className="text-sm text-muted-foreground">{t('noEntries')}</p>
      )}
    </div>
  )
}

function ReleaseMetaLine({
  release,
  installed,
}: {
  release: AppReleaseInfo
  installed?: boolean
}) {
  const t = useTranslations('appInfos')
  const dateLabel = formatPublishedAt(release.publishedAt)
  return (
    <p className="text-xs text-muted-foreground">
      {[
        release.tag,
        dateLabel ? t('published', { date: dateLabel }) : null,
        installed ? t('installed') : null,
        release.prerelease ? t('prerelease') : null,
      ]
        .filter(Boolean)
        .join(' · ')}
    </p>
  )
}

export function AppInfosPage() {
  const t = useTranslations('appInfos')
  const tc = useTranslations('common')
  const roadmapQuery = useQuery({
    queryKey: queryKeys.feedback.roadmap,
    queryFn: async () => {
      const data = await fetchApiData<RoadmapPayload>('/api/feedback/roadmap', {
        credentials: 'include',
      })
      // Altes Format (Array) aus einem Cache ignorieren
      return Array.isArray(data) ? EMPTY_ROADMAP : data
    },
    // Roadmap kommt von GitHub (Milestones/Issues) – ändert sich selten
    staleTime: 10 * 60_000,
  })
  const roadmap = roadmapQuery.data ?? EMPTY_ROADMAP
  const roadmapLoading = roadmapQuery.isPending
  const roadmapError = roadmapQuery.isError
    ? roadmapQuery.error instanceof Error && roadmapQuery.error.message
      ? roadmapQuery.error.message
      : t('roadmapFailed')
    : null

  const [releasesOpen, setReleasesOpen] = useState(false)
  const [releaseView, setReleaseView] = useState<ReleaseView>('detail')
  const [releasesLoading, setReleasesLoading] = useState(false)
  const [releasesLoadingMore, setReleasesLoadingMore] = useState(false)
  const [releasesError, setReleasesError] = useState<string | null>(null)
  const [releases, setReleases] = useState<AppReleaseInfo[]>([])
  const [changelogLink, setChangelogLink] = useState<string | null>(null)
  const [currentRelease, setCurrentRelease] = useState<AppReleaseInfo | null>(null)
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)

  const contentTopRef = useRef<HTMLDivElement | null>(null)
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null)
  const loadingMoreRef = useRef(false)

  const getModalScroller = () => {
    const node = contentTopRef.current
    const scroller = node?.closest('.overflow-y-auto')
    return scroller instanceof HTMLElement ? scroller : null
  }

  const fetchReleasesPage = useCallback(async (nextPage: number) => {
    const res = await fetch(`/api/app/releases?page=${nextPage}`, {
      credentials: 'include',
    })
    const json = (await res.json()) as ApiResponse<ReleasesPagePayload>
    if (!json.success || !json.data) {
      throw new Error(apiFehlertext(json) ?? t('releasesFailed'))
    }
    return json.data
  }, [t])

  const loadInitialReleases = useCallback(async () => {
    setReleasesLoading(true)
    setReleasesError(null)
    try {
      const data = await fetchReleasesPage(1)
      setReleases(data.releases)
      setChangelogLink(data.changelogUrl ?? null)
      setCurrentRelease(data.current)
      setPage(data.page)
      setHasMore(data.hasMore)
      const initial =
        data.current ?? data.releases[0] ?? null
      setSelectedTag(initial?.tag ?? null)
      setReleaseView(initial ? 'detail' : 'list')
    } catch (err) {
      setReleasesError(
        err instanceof Error ? err.message : t('releasesFailed')
      )
      setReleases([])
      setCurrentRelease(null)
      setSelectedTag(null)
      setPage(0)
      setHasMore(false)
    } finally {
      setReleasesLoading(false)
    }
  }, [fetchReleasesPage, t])

  const loadMoreReleases = useCallback(async () => {
    if (!hasMore || loadingMoreRef.current || releasesLoading) return
    loadingMoreRef.current = true
    setReleasesLoadingMore(true)
    try {
      const data = await fetchReleasesPage(page + 1)
      setReleases((prev) => mergeReleases(prev, data.releases))
      setPage(data.page)
      setHasMore(data.hasMore)
    } catch {
      /* stiller Fehlschlag beim Nachladen – Liste bleibt nutzbar */
    } finally {
      loadingMoreRef.current = false
      setReleasesLoadingMore(false)
    }
  }, [fetchReleasesPage, hasMore, page, releasesLoading])


  // Infinite scroll nur in der Listenansicht
  useEffect(() => {
    if (!releasesOpen || releaseView !== 'list' || !hasMore) return
    const sentinel = loadMoreSentinelRef.current
    if (!sentinel) return

    const root = getModalScroller()
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreReleases()
        }
      },
      { root, rootMargin: '120px', threshold: 0 }
    )
    obs.observe(sentinel)
    return () => obs.disconnect()
  }, [releasesOpen, releaseView, hasMore, loadMoreReleases, releases.length])

  // Beim gezielten Ansichtswechsel nach oben – nicht mitten in gemischtem Content springen
  useEffect(() => {
    if (!releasesOpen) return
    const scroller = getModalScroller()
    if (scroller) scroller.scrollTop = 0
  }, [releaseView, selectedTag, releasesOpen])

  const openReleasesModal = () => {
    setReleasesOpen(true)
    if (page === 0 && !releasesLoading) void loadInitialReleases()
  }

  const selectedRelease = useMemo(() => {
    if (!selectedTag) return currentRelease
    return (
      releases.find((r) => r.tag === selectedTag) ??
      (currentRelease?.tag === selectedTag ? currentRelease : null)
    )
  }, [releases, selectedTag, currentRelease])

  const openReleaseDetail = (tag: string) => {
    setSelectedTag(tag)
    setReleaseView('detail')
  }

  const lastReleased = roadmap.lastReleased
  const hasActiveRoadmap = roadmap.upcoming.length > 0 || roadmap.unscheduled.length > 0
  const isCurrentSelected =
    !!selectedRelease &&
    !!currentRelease &&
    selectedRelease.tag === currentRelease.tag

  const modalTitle =
    releaseView === 'list'
      ? t('releasesTitle')
      : selectedRelease?.name ?? t('releaseNotes')

  const modalDescription =
    releaseView === 'list'
      ? t('listHint')
      : selectedRelease
        ? [
            selectedRelease.tag,
            formatPublishedAt(selectedRelease.publishedAt)
              ? t('published', { date: formatPublishedAt(selectedRelease.publishedAt) ?? '' })
              : null,
            isCurrentSelected ? t('installed') : null,
            selectedRelease.prerelease ? t('prerelease') : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : undefined

  return (
    <div className="space-y-6">
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle>{t('version')}</CardTitle>
        </CardHeader>
        <CardContent>
          <button
            type="button"
            onClick={openReleasesModal}
            className="w-full text-left flex items-start gap-2 rounded-md -mx-1 px-1 py-1 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-lg font-semibold tabular-nums text-foreground">
                {formatAppVersionLabel(APP_VERSION)}
              </p>
              {APP_BUILD_ID ? (
                <p className="text-sm text-muted-foreground tabular-nums">
                  {t('build', { id: APP_BUILD_ID })}
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {t('showReleases')}
              </p>
            </div>
            <ChevronRight
              className="h-4 w-4 text-muted-foreground shrink-0 mt-1.5"
              aria-hidden
            />
          </button>
        </CardContent>
      </Card>
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle>{t('datenschutzTitel')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Link
            href="/datenschutz"
            className="flex items-start gap-2 rounded-md -mx-1 px-1 py-1 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t('datenschutzHinweis')}</p>
            <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" aria-hidden />
          </Link>
        </CardContent>
      </Card>

      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle>{t('roadmap')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-sm text-muted-foreground">
            {t('roadmapIntro')}
          </p>
          {roadmapLoading && <ZeilenSkeleton label={tc('laedt')} />}
          {roadmapError && <p className="text-sm text-destructive">{roadmapError}</p>}
          {!roadmapLoading && !roadmapError && !hasActiveRoadmap && (
            <p className="text-sm text-muted-foreground">{t('noCurrentEntries')}</p>
          )}
          {!roadmapLoading &&
            !roadmapError &&
            roadmap.upcoming.map((version) => (
              <RoadmapVersionSection key={version.version} version={version} />
            ))}
          {!roadmapLoading && !roadmapError && roadmap.unscheduled.length > 0 && (
            <div className="space-y-3">
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold text-brand-heading">{t('unscheduled')}</h3>
                <p className="text-xs text-muted-foreground">{t('unscheduledHint')}</p>
              </div>
              <RoadmapItemList items={roadmap.unscheduled} />
            </div>
          )}
        </CardContent>
      </Card>

      {!roadmapLoading && !roadmapError && lastReleased && lastReleased.items.length > 0 && (
        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>{t('whatsNew')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {[
                t('doneInVersion', { version: lastReleased.version }),
                formatPublishedAt(lastReleased.closedAt)
                  ? t('published', { date: formatPublishedAt(lastReleased.closedAt) ?? '' })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <RoadmapItemList items={lastReleased.items} />
          </CardContent>
        </Card>
      )}

      <DataSourcesCard />

      <ResponsiveModal
        open={releasesOpen}
        onOpenChange={setReleasesOpen}
        title={modalTitle}
        description={modalDescription}
        contentClassName="sm:max-w-lg sm:max-h-[min(85dvh,720px)] sm:overflow-y-auto"
      >
        <div ref={contentTopRef} className="space-y-4 p-1">
          {releasesLoading && (
            <p className="text-sm text-muted-foreground">{tc('pageLoading')}</p>
          )}
          {releasesError && (
            <div className="space-y-3">
              <p className="text-sm text-destructive">{releasesError}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadInitialReleases()}
              >
                {t('retry')}
              </Button>
            </div>
          )}

          {!releasesLoading && !releasesError && releaseView === 'detail' && (
            <>
              {!currentRelease && selectedRelease && (
                <p className="text-xs text-amber-800 dark:text-amber-200">
                  {t('noRelease', { version: formatAppVersionLabel(APP_VERSION) })}
                </p>
              )}

              {selectedRelease ? (
                <div className="space-y-4">
                  {selectedRelease.body ? (
                    <div className="rounded-md border border-border/60 bg-muted/30 px-3 py-3">
                      <ReleaseMarkdown content={selectedRelease.body} />
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t('noNotes')}
                    </p>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full sm:w-auto"
                    onClick={() => setReleaseView('list')}
                  >
                    {t('otherVersions')}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {t('noReleases')}
                  </p>
                  <Button type="button" variant="outline" onClick={() => setReleaseView('list')}>
                    {t('toOverview')}
                  </Button>
                </div>
              )}
            </>
          )}

          {!releasesLoading && !releasesError && releaseView === 'list' && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setReleaseView('detail')}
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
                {t('backToNotes')}
              </button>

              {releases.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('noReleasesLoaded')}</p>
              ) : (
                <ul className="space-y-1">
                  {releases.map((release) => {
                    const installed = currentRelease?.tag === release.tag
                    const active = selectedTag === release.tag
                    return (
                      <li key={release.tag}>
                        <button
                          type="button"
                          onClick={() => openReleaseDetail(release.tag)}
                          className={cn(
                            'w-full text-left flex items-start gap-2 rounded-md border px-2.5 py-2.5',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            active
                              ? 'border-border bg-muted/60'
                              : 'border-transparent hover:bg-muted/50'
                          )}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="text-sm font-medium text-foreground">{release.name}</p>
                            <ReleaseMetaLine release={release} installed={installed} />
                          </div>
                          <ChevronRight
                            className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5"
                            aria-hidden
                          />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}

              <div ref={loadMoreSentinelRef} className="h-4" aria-hidden />
              {releasesLoadingMore && (
                <p className="text-xs text-muted-foreground text-center">{t('loadingMore')}</p>
              )}
              {!hasMore && releases.length > 0 && (
                <p className="text-xs text-muted-foreground text-center">{t('allLoaded')}</p>
              )}
              {changelogLink && (
                <p className="text-xs text-center">
                  <a
                    href={changelogLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    {t('changelog')}
                  </a>
                </p>
              )}
            </div>
          )}
        </div>
      </ResponsiveModal>
    </div>
  )
}
