/**
 * Zentrales Schema für Web-Push-Nachrichten.
 * Neue Auslöser/Typen hier ergänzen (Builder + ggf. resolvePushUrl).
 */

import { formatEndstandMediaList } from '@/lib/verbrauch-endstand'
import type { FeedbackStatus, FeedbackType } from '@/lib/github-feedback'
import { formatDate } from '@/lib/i18n/format'

export const PUSH_SCHEMA_VERSION = 1 as const

/** Bekannte Push-Typen – bei neuen Auslösern erweitern */
export type PushNotificationType =
  | 'rastplatz_nearby'
  | 'optimierung_due'
  | 'wartung_due'
  | 'restzahlung_due'
  | 'verbrauch_endstand'
  | 'feedback_status'

export type PushNotificationPayload = {
  schema_version: typeof PUSH_SCHEMA_VERSION
  type: PushNotificationType
  title: string
  body: string
  /** Eindeutiger Tag pro Typ+Kontext (ersetzt ältere Notification) */
  tag: string
  /** Optional; sonst aus type + data abgeleitet */
  url?: string
  /** Typ-spezifische Metadaten (z. B. IDs für Deep-Links) */
  data?: Record<string, string | number | boolean | null>
}

const VALID_TYPES = new Set<string>([
  'rastplatz_nearby',
  'optimierung_due',
  'wartung_due',
  'restzahlung_due',
  'verbrauch_endstand',
  'feedback_status',
])

export function isPushNotificationPayload(value: unknown): value is PushNotificationPayload {
  if (!value || typeof value !== 'object') return false
  const o = value as Record<string, unknown>
  const schemaOk = o.schema_version === PUSH_SCHEMA_VERSION || o.schema_version === '1'
  return (
    schemaOk &&
    typeof o.type === 'string' &&
    VALID_TYPES.has(o.type) &&
    typeof o.title === 'string' &&
    typeof o.body === 'string' &&
    typeof o.tag === 'string'
  )
}

/** Standard-URL pro Typ, wenn keine url im Payload gesetzt ist */
export function resolvePushUrl(payload: PushNotificationPayload): string {
  if (payload.url?.trim()) return payload.url.trim()

  switch (payload.type) {
    case 'rastplatz_nearby': {
      const id = payload.data?.rastplatz_id
      return typeof id === 'string' && id ? `/rastplaetze` : '/rastplaetze'
    }
    case 'optimierung_due':
      return '/tools/optimierungen'
    case 'wartung_due':
      return '/tools/wartung'
    case 'restzahlung_due': {
      const urlaubId = payload.data?.urlaub_id
      return typeof urlaubId === 'string' && urlaubId
        ? `/urlaube/${encodeURIComponent(urlaubId)}`
        : '/urlaube'
    }
    case 'verbrauch_endstand':
      return payload.url?.trim() || '/tools/verbrauch'
    case 'feedback_status': {
      const submissionId = payload.data?.submission_id
      return feedbackDetailHref(typeof submissionId === 'string' ? submissionId : null)
    }
    default:
      return '/'
  }
}

/** Anzeige-Optionen für den Service Worker */
export function toServiceWorkerNotification(
  payload: PushNotificationPayload
): { title: string; options: NotificationOptions } {
  return {
    title: payload.title,
    options: {
      body: payload.body,
      icon: '/icons/192?v=5',
      badge: '/icons/192?v=5',
      tag: payload.tag,
      data: {
        schema_version: payload.schema_version,
        type: payload.type,
        url: resolvePushUrl(payload),
        ...(payload.data ?? {}),
      },
    },
  }
}

// --- Builder pro Typ ---

export const RASTPLATZ_NEARBY_ALERT_KM = 30

export function buildRastplatzNearbyPush(params: {
  rastplatzId: string
  name: string
  distanceKm: number
}): PushNotificationPayload {
  const distLabel =
    params.distanceKm >= 10
      ? `${Math.round(params.distanceKm)} km`
      : `${Math.round(params.distanceKm * 10) / 10} km`

  return {
    schema_version: PUSH_SCHEMA_VERSION,
    type: 'rastplatz_nearby',
    title: 'Rastplatz-Empfehlung voraus',
    body: `In ca. ${distLabel}: ${params.name}`,
    tag: `rastplatz_nearby:${params.rastplatzId}`,
    url: '/rastplaetze',
    data: {
      rastplatz_id: params.rastplatzId,
      distance_km: Math.round(params.distanceKm * 10) / 10,
    },
  }
}

function formatFaelligAmDe(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  if (!y || !m || !d) return ymd
  return formatDate(new Date(y, m - 1, d), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

function truncateTitel(titel: string, max = 40): string {
  const t = titel.trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** Eine Sammel-Push für alle am gleichen Reminder-Tag fälligen Optimierungen. */
export function buildOptimierungDuePush(params: {
  items: Array<{ id: string; titel: string }>
  faelligAm: string
  weeksBefore: 2 | 4
}): PushNotificationPayload {
  const weeks = params.weeksBefore
  const dateLabel = formatFaelligAmDe(params.faelligAm)
  const count = params.items.length
  const titles = params.items.map((i) => truncateTitel(i.titel))

  let body: string
  if (count === 1) {
    body = `In ${weeks} Wochen: ${titles[0]} (fällig am ${dateLabel})`
  } else if (count <= 3) {
    body = `Fällig am ${dateLabel}: ${titles.join(', ')}`
  } else {
    body = `Fällig am ${dateLabel}: ${titles.slice(0, 2).join(', ')} und ${count - 2} weitere`
  }

  return {
    schema_version: PUSH_SCHEMA_VERSION,
    type: 'optimierung_due',
    title:
      count === 1
        ? weeks === 4
          ? 'Optimierung in 4 Wochen fällig'
          : 'Optimierung in 2 Wochen fällig'
        : `${count} Optimierungen in ${weeks} Wochen fällig`,
    body,
    tag: `optimierung_due:${weeks}w:${params.faelligAm}`,
    url: '/tools/optimierungen',
    data: {
      count,
      weeks_before: weeks,
      faellig_am: params.faelligAm,
    },
  }
}

/** Sammel-Push für fällige Wartungseinträge. */
export function buildWartungDuePush(params: {
  items: Array<{
    id: string
    name: string
    ampel_status: string
    naechste_faelligkeit: string | null
  }>
  today: string
}): PushNotificationPayload {
  const count = params.items.length
  const overdue = params.items.filter((i) => i.ampel_status === 'ueberfaellig').length
  const titles = params.items.map((i) => truncateTitel(i.name))

  let body: string
  if (count === 1) {
    const first = params.items[0]
    const title = first ? truncateTitel(first.name) : 'Eintrag'
    const due = first?.naechste_faelligkeit
    body = due ? `${title} (fällig ${formatFaelligAmDe(due)})` : title
  } else if (count <= 3) {
    body = titles.join(', ')
  } else {
    body = `${titles.slice(0, 2).join(', ')} und ${count - 2} weitere`
  }

  return {
    schema_version: PUSH_SCHEMA_VERSION,
    type: 'wartung_due',
    title:
      overdue > 0
        ? count === 1
          ? 'Wartung überfällig'
          : `${overdue} Wartung${overdue > 1 ? 'en' : ''} überfällig`
        : count === 1
          ? 'Wartung fällig'
          : `${count} Wartungen fällig`,
    body,
    tag: `wartung_due:${params.today}`,
    url: '/tools/wartung',
    data: { count, overdue, date: params.today },
  }
}

/** Push 30 Tage vor restzahlung_faellig_am. */
export function buildRestzahlungDuePush(params: {
  stayId: string
  urlaubId: string
  campingplatzName: string
  faelligAm: string
}): PushNotificationPayload {
  const dateLabel = formatFaelligAmDe(params.faelligAm)
  const name = truncateTitel(params.campingplatzName, 36)
  return {
    schema_version: PUSH_SCHEMA_VERSION,
    type: 'restzahlung_due',
    title: 'Restzahlung in 30 Tagen fällig',
    body: `${name} · fällig am ${dateLabel}`,
    tag: `restzahlung_due:${params.stayId}:${params.faelligAm}`,
    url: `/urlaube/${encodeURIComponent(params.urlaubId)}`,
    data: {
      stay_id: params.stayId,
      urlaub_id: params.urlaubId,
      faellig_am: params.faelligAm,
    },
  }
}

/** Push nach Heimkehr: fehlende Verbrauchs-Endstände. */
export function buildVerbrauchEndstandPush(params: {
  urlaubId: string
  urlaubTitel: string
  mediaNames: string[]
}): PushNotificationPayload {
  const media = formatEndstandMediaList(params.mediaNames)
  const titel = truncateTitel(params.urlaubTitel, 36)
  return {
    schema_version: PUSH_SCHEMA_VERSION,
    type: 'verbrauch_endstand',
    title: 'Endstände erfassen',
    body: `${media} von ${titel} noch ohne Endstand`,
    tag: `verbrauch_endstand:${params.urlaubId}`,
    url: '/tools/verbrauch',
    data: {
      urlaub_id: params.urlaubId,
      media_count: params.mediaNames.length,
    },
  }
}

/** Push bei Statusänderung einer selbst eingereichten Feedback-Meldung. */
/** Deep-Link auf „Meine Meldungen“ – mit ID öffnet die Seite die Meldung direkt im Modal. */
export function feedbackDetailHref(submissionId: string | null | undefined): string {
  const id = submissionId?.trim()
  return id ? `/einstellungen/feedback?meldung=${encodeURIComponent(id)}` : '/einstellungen/feedback'
}

/** Push-Titel je nach Meldungstyp und neuem Status (z. B. „Fehler behoben“). */
export function feedbackStatusPushTitle(type: FeedbackType | null, status: FeedbackStatus): string {
  const bug = type === 'bug'
  const enhancement = type === 'enhancement'
  switch (status) {
    case 'erledigt':
      return bug ? 'Fehler behoben' : enhancement ? 'Verbesserung umgesetzt' : 'Meldung erledigt'
    case 'in_test':
      return bug ? 'Fehlerbehebung im Test' : enhancement ? 'Verbesserung im Test' : 'Meldung im Test'
    case 'in_progress':
      return bug ? 'Fehler wird behoben' : enhancement ? 'Verbesserung in Arbeit' : 'Meldung in Arbeit'
    case 'todo':
      return bug ? 'Fehler eingeplant' : enhancement ? 'Verbesserung eingeplant' : 'Meldung eingeplant'
    default:
      return 'Status deiner Meldung'
  }
}

export function buildFeedbackStatusPush(params: {
  submissionId: string
  issueNumber: number
  title: string
  type: FeedbackType | null
  status: FeedbackStatus
  statusLabel: string
}): PushNotificationPayload {
  const titleShort = truncateTitel(params.title, 42)
  const completed = params.status === 'erledigt'
  const subject = params.type === 'bug' ? 'Deine Fehlermeldung' : params.type === 'enhancement' ? 'Dein Vorschlag' : 'Deine Meldung'
  return {
    schema_version: PUSH_SCHEMA_VERSION,
    type: 'feedback_status',
    title: feedbackStatusPushTitle(params.type, params.status),
    body: completed
      ? `${subject} „${titleShort}“ ist erledigt (#${params.issueNumber}).`
      : `${subject} „${titleShort}“: ${params.statusLabel} (#${params.issueNumber}).`,
    tag: `feedback_status:${params.submissionId}:${params.statusLabel}`,
    url: feedbackDetailHref(params.submissionId),
    data: {
      submission_id: params.submissionId,
      issue_number: params.issueNumber,
      status_label: params.statusLabel,
      completed,
    },
  }
}

/** Client: Push an eigenes Gerät senden (GPS läuft im UI, nicht im SW). */
export async function sendClientPushNotification(
  payload: PushNotificationPayload
): Promise<boolean> {
  if (typeof window === 'undefined') return false
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return false
  }
  try {
    const res = await fetch('/api/push/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const json = (await res.json()) as { success?: boolean }
    return !!json.success
  } catch {
    return false
  }
}
