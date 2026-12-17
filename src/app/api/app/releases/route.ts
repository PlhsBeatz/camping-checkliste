import { NextResponse } from 'next/server'
import { APP_VERSION } from '@/lib/app-version'
import {
  APP_RELEASES_PAGE_SIZE,
  fetchGitHubReleaseByTag,
  fetchGitHubReleases,
  findReleaseForAppVersion,
  normalizeVersionTag,
} from '@/lib/github-feedback'
import { withAuth } from '@/lib/api-handler'
import { z } from 'zod'

/** Ungültige Seite → 1 (wie bisher) */
const releasesQuery = z.object({ page: z.string().max(20).optional() })

export const GET = withAuth(
  async ({ env, query }) => {
    if (!env.GITHUB_TOKEN?.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: 'Releases sind nicht konfiguriert (GITHUB_TOKEN fehlt).',
        },
        { status: 503 }
      )
    }

    const pageParam = Number(query.page || '1')
    const page = Number.isFinite(pageParam) && pageParam > 0 ? Math.floor(pageParam) : 1
    const perPage = APP_RELEASES_PAGE_SIZE

    const list = await fetchGitHubReleases({ page, perPage })

    // Aktuelles Release gezielt laden (kann älter sein als Seite 1)
    let current = page === 1 ? await fetchGitHubReleaseByTag(APP_VERSION) : null
    if (page === 1 && !current) {
      current = findReleaseForAppVersion(list.releases, APP_VERSION)
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          appVersion: APP_VERSION,
          appVersionNormalized: normalizeVersionTag(APP_VERSION),
          current,
          releases: list.releases,
          page: list.page,
          perPage: list.perPage,
          hasMore: list.hasMore,
        },
      },
      {
        headers: {
          'Cache-Control': 'private, max-age=120',
        },
      }
    )
  },
  { route: 'GET /api/app/releases', query: releasesQuery, gast: true }
)
