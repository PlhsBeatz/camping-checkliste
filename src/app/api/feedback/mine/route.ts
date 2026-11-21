import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'
import { getDB, type CloudflareEnv } from '@/lib/db'
import { processFeedbackStatusPush } from '@/lib/feedback-status-push'
import {
  feedbackStatusLabel,
  isFeedbackStatus,
  type FeedbackStatus,
  type FeedbackType,
} from '@/lib/github-feedback'
import { logger } from '@/lib/logger'

type Row = {
  id: string
  github_issue_number: number
  title: string
  type: string
  created_at: string
  known_status: string | null
}

async function loadMineRows(
  db: Awaited<ReturnType<typeof getDB>>,
  userId: string
): Promise<Row[]> {
  try {
    const { results } = await db
      .prepare(
        `SELECT id, github_issue_number, title, type, created_at, known_status
         FROM feedback_submissions
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .bind(userId)
      .all<Row>()
    return results ?? []
  } catch {
    const { results } = await db
      .prepare(
        `SELECT id, github_issue_number, title, type, created_at
         FROM feedback_submissions
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .bind(userId)
      .all<Omit<Row, 'known_status'>>()
    return (results ?? []).map((r) => ({ ...r, known_status: null }))
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    // Offene Meldungen live mit GitHub abgleichen (+ Push bei Statuswechsel).
    // Ohne das bliebe known_status auf dem Insert-Wert „eingegangen“ bis zum Tages-Cron.
    try {
      await processFeedbackStatusPush(db, { userId: userContext.userId })
    } catch (err) {
      logger.warn('processFeedbackStatusPush (mine) failed', err, { route: '/api/feedback/mine' })
    }

    const rows = await loadMineRows(db, userContext.userId)

    const data = rows.map((row) => {
      const status: FeedbackStatus = isFeedbackStatus(row.known_status)
        ? row.known_status
        : 'eingegangen'
      const type = row.type as FeedbackType
      return {
        id: row.id,
        issueNumber: row.github_issue_number,
        title: row.title,
        type,
        status,
        statusLabel: feedbackStatusLabel(status),
        createdAt: row.created_at,
      }
    })

    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error('GET /api/feedback/mine', message, { route: '/api/feedback/mine' })
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
