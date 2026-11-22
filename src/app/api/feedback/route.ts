import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import {
  buildFeedbackIssueBody,
  createFeedbackIssue,
  type FeedbackType,
} from '@/lib/github-feedback'
import { formatAppVersionDisplay } from '@/lib/app-version'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'

const feedbackSchema = z.object({
  title: zText(200).nullish().transform(legacyNull),
  description: zText(10_000).nullish().transform(legacyNull),
  type: zText(50).nullish().transform(legacyNull),
})


const MAX_TITLE = 120
const MAX_DESCRIPTION = 4000
const RATE_LIMIT_PER_DAY = 5

function isFeedbackType(v: unknown): v is FeedbackType {
  return v === 'bug' || v === 'enhancement'
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth

    if (!process.env.GITHUB_TOKEN?.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: 'Feedback ist noch nicht konfiguriert (GITHUB_TOKEN fehlt).',
        },
        { status: 503 }
      )
    }

    const parsedBody = await parseJsonBody(request, feedbackSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const description =
      typeof body.description === 'string' ? body.description.trim() : ''
    const type = body.type

    if (!title || title.length > MAX_TITLE) {
      return NextResponse.json(
        { success: false, error: `Titel erforderlich (max. ${MAX_TITLE} Zeichen).` },
        { status: 400 }
      )
    }
    if (!description || description.length > MAX_DESCRIPTION) {
      return NextResponse.json(
        {
          success: false,
          error: `Beschreibung erforderlich (max. ${MAX_DESCRIPTION} Zeichen).`,
        },
        { status: 400 }
      )
    }
    if (!isFeedbackType(type)) {
      return NextResponse.json(
        { success: false, error: 'Typ muss bug oder enhancement sein.' },
        { status: 400 }
      )
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const countRow = await db
      .prepare(
        `SELECT COUNT(*) as c FROM feedback_submissions
         WHERE user_id = ? AND created_at >= datetime('now', 'start of day')`
      )
      .bind(userContext.userId)
      .first<{ c: number }>()

    if ((countRow?.c ?? 0) >= RATE_LIMIT_PER_DAY) {
      return NextResponse.json(
        {
          success: false,
          error: `Maximal ${RATE_LIMIT_PER_DAY} Meldungen pro Tag.`,
        },
        { status: 429 }
      )
    }

    const issueBody = buildFeedbackIssueBody({
      description,
      type,
      userEmail: userContext.email,
      userId: userContext.userId,
      userAgent: request.headers.get('user-agent'),
      appVersion: formatAppVersionDisplay(),
    })

    const issue = await createFeedbackIssue({
      title,
      body: issueBody,
      type,
    })

    const id = crypto.randomUUID()
    try {
      await db
        .prepare(
          `INSERT INTO feedback_submissions
             (id, user_id, github_issue_number, title, type, description, known_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'eingegangen', datetime('now'))`
        )
        .bind(id, userContext.userId, issue.number, title, type, description)
        .run()
    } catch {
      // Migration 0074 noch nicht angewendet
      await db
        .prepare(
          `INSERT INTO feedback_submissions (id, user_id, github_issue_number, title, type, created_at)
           VALUES (?, ?, ?, ?, ?, datetime('now'))`
        )
        .bind(id, userContext.userId, issue.number, title, type)
        .run()
    }

    return NextResponse.json({
      success: true,
      data: {
        id,
        issueNumber: issue.number,
        title,
        type,
      },
    })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/feedback')
  }
}
