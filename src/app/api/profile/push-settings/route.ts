import { NextResponse } from 'next/server'
import { getUserPushSettings, updateUserPushSettings } from '@/lib/db/users'
import { canReceiveOptimierungPush } from '@/lib/faehigkeiten'
import {
  isFeedbackNotifyMode,
  type UserPushSettings,
} from '@/lib/push-settings'
import { withAuth, zJsonObject } from '@/lib/api-handler'

/** Felder prüft parseBody einzeln (fehlende optionale Schalter → Standardwert) */
const settingsSchema = zJsonObject

function parseBody(body: unknown): UserPushSettings | null {
  if (!body || typeof body !== 'object') return null
  const o = body as Record<string, unknown>
  if (typeof o.enabled !== 'boolean') return null
  if (typeof o.rastplatzNearby !== 'boolean') return null
  if (typeof o.optimierungFaelligkeit !== 'boolean') return null
  const wartungFaelligkeit =
    typeof o.wartungFaelligkeit === 'boolean' ? o.wartungFaelligkeit : true
  const restzahlungFaelligkeit =
    typeof o.restzahlungFaelligkeit === 'boolean' ? o.restzahlungFaelligkeit : true
  const verbrauchEndstand =
    typeof o.verbrauchEndstand === 'boolean' ? o.verbrauchEndstand : true
  const feedbackMeldungen =
    typeof o.feedbackMeldungen === 'boolean' ? o.feedbackMeldungen : false
  const feedbackNotifyMode = isFeedbackNotifyMode(o.feedbackNotifyMode)
    ? o.feedbackNotifyMode
    : 'done'
  return {
    enabled: o.enabled,
    rastplatzNearby: o.rastplatzNearby,
    optimierungFaelligkeit: o.optimierungFaelligkeit,
    wartungFaelligkeit,
    restzahlungFaelligkeit,
    verbrauchEndstand,
    feedbackMeldungen,
    feedbackNotifyMode,
  }
}

function toResponseData(
  settings: UserPushSettings & { browserSubscribed?: boolean }
) {
  return {
    enabled: settings.enabled,
    rastplatzNearby: settings.rastplatzNearby,
    optimierungFaelligkeit: settings.optimierungFaelligkeit,
    wartungFaelligkeit: settings.wartungFaelligkeit,
    restzahlungFaelligkeit: settings.restzahlungFaelligkeit,
    verbrauchEndstand: settings.verbrauchEndstand,
    feedbackMeldungen: settings.feedbackMeldungen,
    feedbackNotifyMode: settings.feedbackNotifyMode,
    browserSubscribed: settings.browserSubscribed ?? false,
  }
}

export const GET = withAuth(
  async ({ db, userContext }) => {
    const settings = await getUserPushSettings(db, userContext.userId)
    if (!settings) {
      return NextResponse.json(
        { success: false, error: 'Push-Einstellungen konnten nicht geladen werden.' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      data: toResponseData(settings),
    })
  },
  { route: 'GET /api/profile/push-settings' }
)

export const PUT = withAuth(
  async ({ db, body, userContext }) => {
    const parsed = parseBody(body)
    if (!parsed) {
      return NextResponse.json(
        {
          success: false,
          error: 'enabled, rastplatzNearby und optimierungFaelligkeit (boolean) erforderlich',
        },
        { status: 400 }
      )
    }

    // Optimierungen-Push nur Admins/System-Admins – Präferenz für andere unverändert lassen
    const existing = await getUserPushSettings(db, userContext.userId)
    const toSave: UserPushSettings = canReceiveOptimierungPush(userContext)
      ? parsed
      : {
          ...parsed,
          optimierungFaelligkeit: existing?.optimierungFaelligkeit ?? true,
        }

    const ok = await updateUserPushSettings(db, userContext.userId, toSave)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Speichern fehlgeschlagen' }, { status: 500 })
    }

    const settings = await getUserPushSettings(db, userContext.userId)
    return NextResponse.json({
      success: true,
      data: settings ? toResponseData(settings) : toSave,
    })
  },
  { route: 'PUT /api/profile/push-settings', schema: settingsSchema }
)
