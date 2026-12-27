import { NextResponse } from 'next/server'
import { canAccessConfig, canReadOptimierung, canReadWartung } from '@/lib/permissions'
import { canSeeAllVacations } from '@/lib/faehigkeiten'
import { buildAttentionFeed, MAX_ATTENTION_ITEMS } from '@/lib/attention-feed'
import { loadAttentionFeedInput } from '@/lib/attention-feed-sources'
import { ladeEinrichtungHinweise } from '@/lib/db/einrichtung-extras'
import { parseGeoPoint } from '@/lib/sonnen-hub-arrival'
import { modulWirksam, withAuth, zText } from '@/lib/api-handler'
import { logger } from '@/lib/logger'
import type { Modul } from '@/lib/module'
import { z } from 'zod'

const feedQuery = z.object({
  count: zText(10).optional(),
  lat: zText(50).optional(),
  lng: zText(50).optional(),
})

export const GET = withAuth(
  async ({ db, env, query, userContext }) => {
    const includeAdminItems = canAccessConfig(userContext)
    // Abgeschaltete Module (#255) liefern keine Einträge und lösen keine Abfragen aus
    const modulAn = (modul: Modul) => modulWirksam(userContext.mandant, modul)
    const includeWartungItems = canReadWartung(userContext) && modulAn('wartung')
    const includeOptimierungItems = canReadOptimierung(userContext) && modulAn('optimierungen')

    const mitreisenderFilter =
      !canSeeAllVacations(userContext) && userContext.mitreisenderId
        ? userContext.mitreisenderId
        : undefined

    const userPosition = parseGeoPoint(query.lat ?? null, query.lng ?? null)

    // Offene Extras der Einrichtung nur im vollen Feed, nicht beim Badge-Zähler
    const einrichtungLaden =
      query.count === '1' || userContext.mandant.onboardingOffen
        ? null
        : ladeEinrichtungHinweise(db, userContext, {
            ...process.env,
            ...(env as unknown as Record<string, unknown>),
          }).catch((error) => {
            // Eine Erinnerung darf „Heute“ nicht aufhalten
            logger.error('Einrichtungshinweise laden fehlgeschlagen', error, { route: 'GET /api/attention' })
            return null
          })

    const input = await loadAttentionFeedInput(db, {
      mandantId: userContext.mandantId,
      includeAdminItems,
      includeWartungItems,
      includeOptimierungItems,
      mitreisenderFilter,
      userId: userContext.userId,
      locale: userContext.sprache,
      userPosition,
      mode: query.count === '1' ? 'count' : 'full',
    })
    const feed = buildAttentionFeed({ ...input, modulAn })

    const payload = {
      ...feed,
      items: feed.items.slice(0, MAX_ATTENTION_ITEMS),
      einrichtung: await einrichtungLaden,
    }

    if (query.count === '1') {
      const res = NextResponse.json({ success: true, badgeCount: feed.badgeCount })
      res.headers.set('Cache-Control', 'private, no-store')
      return res
    }

    const res = NextResponse.json({ success: true, data: payload })
    res.headers.set('Cache-Control', 'private, no-store')
    return res
  },
  { route: 'GET /api/attention', query: feedQuery }
)
