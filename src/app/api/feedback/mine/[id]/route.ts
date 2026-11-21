import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'
import { getDB, type CloudflareEnv } from '@/lib/db'
import { processFeedbackStatusPush } from '@/lib/feedback-status-push'
import {
  extractFeedbackDescription,
  fetchIssuesByNumbers,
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
  description: string | null
  known_status: string | null
  created_at: string
}

async function loadMineRow(
  db: Awaited<ReturnType<typeof getDB>>,
  id: string,
  userId: string
): Promise<Row | null> {
  try {
    return (
      (await db
        .prepare(
          `SELECT id, github_issue_number, title, type, description, known_status, created_at
           FROM feedback_submissions
           WHERE id = ? AND user_id = ?`
        )
        .bind(id, userId)
        .first<Row>()) ?? null
    )
  } catch {
    const legacy = await db
      .prepare(
        `SELECT id, github_issue_number, title, type, created_at
         FROM feedback_submissions
         WHERE id = ? AND user_id = ?`
      )
      .bind(id, userId)
      .first<Omit<Row, 'description' | 'known_status'>>()
    if (!legacy) return null
    return { ...legacy, description: null, known_status: null }
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth

    const { id } = await context.params
    if (!id?.trim()) {
      return NextResponse.json({ success: false, error: 'ID fehlt.' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    // Status live nachziehen (geschlossene Issues → erledigt + ggf. Push)
    try {
      await processFeedbackStatusPush(db, { userId: userContext.userId })
    } catch (err) {
      logger.warn('processFeedbackStatusPush (mine/[id]) failed', err, { route: '/api/feedback/mine/[id]' })
    }

    const row = await loadMineRow(db, id, userContext.userId)

    if (!row) {
      return NextResponse.json(
        { success: false, error: 'Meldung nicht gefunden.' },
        { status: 404 }
      )
    }

    let status: FeedbackStatus = isFeedbackStatus(row.known_status)
      ? row.known_status
      : 'eingegangen'
    let type = row.type as FeedbackType
    let title = row.title
    let description = (row.description ?? '').trim()

    // Beschreibung einmalig von GitHub nachladen, falls lokal leer
    const needsBody =
      Boolean(process.env.GITHUB_TOKEN?.trim()) && !description

    if (needsBody) {
      try {
        const live = await fetchIssuesByNumbers([row.github_issue_number], undefined, {
          includeBody: true,
        })
        const item = live.get(row.github_issue_number)
        if (item) {
          title = item.title || title
          if (item.type) type = item.type
          if (!isFeedbackStatus(row.known_status)) {
            status = item.status
          }
          if (item.description) {
            description = item.description
          }
          try {
            await db
              .prepare(
                `UPDATE feedback_submissions
                 SET known_status = ?, title = ?, description = ?
                 WHERE id = ? AND user_id = ?`
              )
              .bind(status, title, description, row.id, userContext.userId)
              .run()
          } catch {
            /* Migration ggf. unvollständig */
          }
        }
      } catch (err) {
        logger.warn('GET /api/feedback/mine/[id] GitHub body', err, { route: '/api/feedback/mine/[id]' })
      }
    }

    if (description.includes('\n---\n') || description.includes('_Aus der App gemeldet_')) {
      description = extractFeedbackDescription(description)
    }

    return NextResponse.json({
      success: true,
      data: {
        id: row.id,
        issueNumber: row.github_issue_number,
        title,
        description,
        type,
        status,
        statusLabel: feedbackStatusLabel(status),
        createdAt: row.created_at,
      },
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error('GET /api/feedback/mine/[id]', message, { route: '/api/feedback/mine/[id]' })
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
