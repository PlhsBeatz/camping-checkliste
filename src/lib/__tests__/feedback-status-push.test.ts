import { describe, expect, it } from 'vitest'
import {
  buildFeedbackStatusPush,
  feedbackDetailHref,
  feedbackStatusPushTitle,
  resolvePushUrl,
} from '@/lib/push-notifications'

describe('Feedback-Status-Push', () => {
  it('benennt den Abschluss je nach Typ konkret', () => {
    expect(feedbackStatusPushTitle('bug', 'erledigt')).toBe('Fehler behoben')
    expect(feedbackStatusPushTitle('enhancement', 'erledigt')).toBe('Verbesserung umgesetzt')
    expect(feedbackStatusPushTitle(null, 'erledigt')).toBe('Meldung erledigt')
    expect(feedbackStatusPushTitle('bug', 'in_progress')).toBe('Fehler wird behoben')
  })

  it('verlinkt direkt auf die Meldung', () => {
    const payload = buildFeedbackStatusPush({
      submissionId: 'abc 1',
      issueNumber: 42,
      title: 'Kartenansicht hängt',
      type: 'bug',
      status: 'erledigt',
      statusLabel: 'Erledigt',
    })
    expect(payload.title).toBe('Fehler behoben')
    expect(payload.body).toContain('#42')
    expect(payload.data?.completed).toBe(true)
    expect(payload.url).toBe('/einstellungen/feedback?meldung=abc%201')
    expect(resolvePushUrl(payload)).toBe('/einstellungen/feedback?meldung=abc%201')
  })

  it('fällt ohne ID auf die Übersicht zurück', () => {
    expect(feedbackDetailHref(null)).toBe('/einstellungen/feedback')
  })
})
