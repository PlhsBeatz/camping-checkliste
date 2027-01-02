import { NextResponse } from 'next/server'
import { getAttentionSnoozes, upsertAttentionSnooze } from '@/lib/db/attention'
import { erinnerungZuruecksetzen } from '@/lib/db/wartung'
import { canAccessConfig, canReadOptimierung, canReadWartung } from '@/lib/permissions'
import { canSeeAllVacations } from '@/lib/faehigkeiten'
import { addCalendarDays, todayInAppTimezone } from '@/lib/app-timezone'
import { buildAttentionFeed, MAX_ATTENTION_ITEMS } from '@/lib/attention-feed'
import { loadAttentionFeedInput } from '@/lib/attention-feed-sources'
import {
  capSnoozeUntil,
  isSnoozePresetDays,
  parseSnoozeUntilYmd,
} from '@/lib/attention-snooze'
import { parseGeoPoint } from '@/lib/sonnen-hub-arrival'
import { withAuth, zJsonObject, apiErrorResponse } from '@/lib/api-handler'

/** Felder prüft der Handler einzeln (days auch als Zeichenkette, until als Datum) */
const snoozeSchema = zJsonObject

function snoozeErrorMessage(reason: 'too_close' | 'overdue' | 'invalid' | 'past_due'): string {
  if (reason === 'overdue') {
    return 'Überfällige Sicherheitswartung kann nicht zurückgestellt werden.'
  }
  if (reason === 'too_close') {
    return 'Sicherheitswartung kann ab 21 Tage vor Fälligkeit nicht mehr zurückgestellt werden.'
  }
  if (reason === 'past_due') {
    return 'Zurückstellen über die Fälligkeit hinaus ist nicht möglich.'
  }
  return 'Ungültiges Zurückstell-Datum.'
}

export const POST = withAuth(
  async ({ db, body: o, userContext }) => {
    const itemKey = typeof o.item_key === 'string' ? o.item_key.trim() : ''
    const hasDays = o.days !== undefined && o.days !== null && o.days !== ''
    const hasUntil = o.until !== undefined && o.until !== null && o.until !== ''
    const days = hasDays ? (typeof o.days === 'number' ? o.days : Number(o.days)) : NaN
    const untilRaw = hasUntil ? o.until : null

    if (!itemKey) {
      return apiErrorResponse(400, 'validation', 'item_key ist erforderlich')
    }
    if (hasDays === hasUntil) {
      return apiErrorResponse(400, 'validation', 'Genau eines von days oder until ist erforderlich')
    }
    if (hasDays && !isSnoozePresetDays(days)) {
      return apiErrorResponse(400, 'validation', 'days muss 1, 3 oder 7 sein')
    }
    const untilYmd = hasUntil ? parseSnoozeUntilYmd(untilRaw) : null
    if (hasUntil && !untilYmd) {
      return apiErrorResponse(400, 'validation', 'until muss ein Datum YYYY-MM-DD sein')
    }

    const includeAdminItems = canAccessConfig(userContext)
    const includeWartungItems = canReadWartung(userContext)
    const includeOptimierungItems = canReadOptimierung(userContext)
    const mitreisenderFilter =
      !canSeeAllVacations(userContext) && userContext.mitreisenderId
        ? userContext.mitreisenderId
        : undefined

    const snoozes = await getAttentionSnoozes(db, userContext.mandantId)
    const input = await loadAttentionFeedInput(db, {
      mandantId: userContext.mandantId,
      includeAdminItems,
      includeWartungItems,
      includeOptimierungItems,
      mitreisenderFilter,
      snoozes,
      userId: userContext.userId,
      locale: userContext.sprache,
      userPosition: parseGeoPoint(o.lat, o.lng),
    })

    const feed = buildAttentionFeed(input)
    const item = feed.items.find((i) => i.key === itemKey)
    if (!item) {
      return apiErrorResponse(404, 'not_found', 'Eintrag nicht gefunden')
    }

    const todayYmd = todayInAppTimezone()
    const requestedUntilYmd = hasDays ? addCalendarDays(todayYmd, days) : untilYmd!
    const cap = capSnoozeUntil({
      todayYmd,
      requestedUntilYmd,
      dueYmd: item.dueYmd,
      sicherheitsrelevant: item.sicherheitsrelevant,
    })
    if (!cap.allowed) {
      return apiErrorResponse(400, 'validation', snoozeErrorMessage(cap.reason))
    }

    const ok = await upsertAttentionSnooze(db, userContext.mandantId, itemKey, cap.untilYmd)
    if (!ok) {
      return apiErrorResponse(500, 'internal', 'Speichern fehlgeschlagen')
    }

    if (itemKey.startsWith('wartung:')) {
      await erinnerungZuruecksetzen(db, userContext.mandantId, itemKey.slice('wartung:'.length))
    }

    const updatedSnoozes = await getAttentionSnoozes(db, userContext.mandantId)
    const updatedFeed = buildAttentionFeed({ ...input, snoozes: updatedSnoozes })
    return NextResponse.json({
      success: true,
      data: {
        ...updatedFeed,
        items: updatedFeed.items.slice(0, MAX_ATTENTION_ITEMS),
      },
      snoozed_until: cap.untilYmd,
    })
  },
  { route: 'POST /api/attention/snooze', schema: snoozeSchema }
)
