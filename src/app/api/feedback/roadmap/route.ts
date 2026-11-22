import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'
import { fetchRoadmap, type RoadmapPayload } from '@/lib/github-feedback'
import { logger } from '@/lib/logger'

const EMPTY_ROADMAP: RoadmapPayload = { upcoming: [], unscheduled: [], lastReleased: null }

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    if (!process.env.GITHUB_TOKEN?.trim()) {
      return NextResponse.json({ success: true, data: EMPTY_ROADMAP })
    }

    const data = await fetchRoadmap()
    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error('GET /api/feedback/roadmap', message, { route: '/api/feedback/roadmap' })
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
