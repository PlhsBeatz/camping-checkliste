import { NextResponse } from 'next/server'
import { fetchRoadmap, type RoadmapPayload } from '@/lib/github-feedback'
import { withAuth } from '@/lib/api-handler'

const EMPTY_ROADMAP: RoadmapPayload = { upcoming: [], unscheduled: [], lastReleased: null }

export const GET = withAuth(
  async ({ env }) => {
    if (!env.GITHUB_TOKEN?.trim()) {
      return NextResponse.json({ success: true, data: EMPTY_ROADMAP })
    }

    const data = await fetchRoadmap()
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/feedback/roadmap', gast: true }
)
