import type { PushNotificationType } from '@/lib/push-notifications'

export type FeedbackNotifyMode = 'done' | 'all'

export function isFeedbackNotifyMode(v: unknown): v is FeedbackNotifyMode {
  return v === 'done' || v === 'all'
}

/** Bekannte Push-Kategorien – bei neuen Auslösern hier ergänzen.
 * Anzeigetexte: messages/de.json → push.option.<key> (#350) */
export const PUSH_NOTIFICATION_OPTIONS = [
  {
    key: 'rastplatzNearby' as const,
    type: 'rastplatz_nearby' as const,
    /** Nur Admins / System-Admins sehen und steuern diese Option im Profil */
    adminOnly: false as const,
  },
  {
    key: 'optimierungFaelligkeit' as const,
    type: 'optimierung_due' as const,
    adminOnly: true as const,
  },
  {
    key: 'wartungFaelligkeit' as const,
    type: 'wartung_due' as const,
    adminOnly: false as const,
  },
  {
    key: 'restzahlungFaelligkeit' as const,
    type: 'restzahlung_due' as const,
    adminOnly: false as const,
  },
  {
    key: 'verbrauchEndstand' as const,
    type: 'verbrauch_endstand' as const,
    adminOnly: false as const,
  },
  {
    key: 'feedbackMeldungen' as const,
    type: 'feedback_status' as const,
    adminOnly: false as const,
  },
] as const

/** Benachrichtigungs-Modi eigener Feedback-Meldungen; Texte: messages/de.json → push.feedbackMode */
export const FEEDBACK_NOTIFY_MODES: readonly FeedbackNotifyMode[] = ['done', 'all']

export const FEEDBACK_PUSH_SETTINGS_HREF = '/einstellungen/benachrichtigungen#push-feedbackMeldungen'

export type PushPreferenceKey = (typeof PUSH_NOTIFICATION_OPTIONS)[number]['key']

export type UserPushSettings = {
  enabled: boolean
  rastplatzNearby: boolean
  optimierungFaelligkeit: boolean
  wartungFaelligkeit: boolean
  restzahlungFaelligkeit: boolean
  verbrauchEndstand: boolean
  /** Default aus – eigene Feedback-Meldungen */
  feedbackMeldungen: boolean
  /** Default: nur Fertigstellung */
  feedbackNotifyMode: FeedbackNotifyMode
}

/** Kurzer Status für Hinweisleisten (Feedback-Seite): `off` oder der aktive Modus. */
export function feedbackNotifySummaryKey(
  settings: Pick<UserPushSettings, 'feedbackMeldungen' | 'feedbackNotifyMode'>
): 'off' | FeedbackNotifyMode {
  if (!settings.feedbackMeldungen) return 'off'
  return settings.feedbackNotifyMode === 'all' ? 'all' : 'done'
}

export type UserPushSettingsResponse = UserPushSettings & {
  browserSubscribed: boolean
  pushSupported: boolean
}

export function isPushTypeEnabled(
  type: PushNotificationType,
  settings: UserPushSettings
): boolean {
  if (!settings.enabled) return false
  switch (type) {
    case 'rastplatz_nearby':
      return settings.rastplatzNearby
    case 'optimierung_due':
      return settings.optimierungFaelligkeit
    case 'wartung_due':
      return settings.wartungFaelligkeit
    case 'restzahlung_due':
      return settings.restzahlungFaelligkeit
    case 'verbrauch_endstand':
      return settings.verbrauchEndstand
    case 'feedback_status':
      return settings.feedbackMeldungen
    default:
      return false
  }
}

/** Für clientseitige Rastplatz-Alerts (GPS): Master + Rastplatz-Typ + Geräte-Abo */
export function canReceivePushAlerts(
  settings: UserPushSettings,
  browserSubscribed: boolean
): boolean {
  return settings.enabled && settings.rastplatzNearby && browserSubscribed
}

/** Client: Endstand-Erinnerung bei Heimkehr */
export function canReceiveVerbrauchEndstandPush(
  settings: UserPushSettings,
  browserSubscribed: boolean
): boolean {
  return settings.enabled && settings.verbrauchEndstand && browserSubscribed
}
