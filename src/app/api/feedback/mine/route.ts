import { NextResponse } from 'next/server'
import type { D1Database } from '@cloudflare/workers-types'
import { processFeedbackStatusPush } from '@/lib/feedback-status-push'
import {
  feedbackStatusLabel,
  isFeedbackStatus,
  type FeedbackStatus,
  type FeedbackType,
} from '@/lib/github-feedback'
import { logger } from '@/lib/logger'
import { withAuth } from '@/lib/api-handler'

type Row = {
  id: string
  github_issue_number: number
  title: string
  type: string
  created_at: string
  known_status: string | null
}

async function loadMineRows(
  db: D1Database,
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

export const GET = withAuth(
  async ({ db, userContext }) => {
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
  },
  { route: 'GET /api/feedback/mine', gast: true }
)
