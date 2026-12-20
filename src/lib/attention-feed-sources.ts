import { createTranslator } from 'next-intl'
import { DEFAULT_LOCALE, type Locale } from '@/i18n/config'
import { nachrichten } from '@/lib/i18n/messages'
import type { D1Database } from '@cloudflare/workers-types'
import { getCampingStaysForVacation, getRestzahlungAttentionStays } from '@/lib/db/campingplaetze'
import { getChecklistenHubSummaries } from '@/lib/db/checklisten'
import { getOptimierungen } from '@/lib/db/optimierungen'
import { getPackStatus, type PackStatusData } from '@/lib/db/pack-status'
import { getPackingGegenstandIdsForVacation, getPackingItemsForHub } from '@/lib/db/packing'
import { getRastplaetzeForHub } from '@/lib/db/rastplaetze'
import type { PackingItem, Rastplatz, Vacation, VacationCampingStay } from '@/lib/db/types'
import { getUserById } from '@/lib/db/users'
import { getVacations } from '@/lib/db/vacations'
import {
  getOpenVerbrauchEndstandMessungen,
  getVerbrauchClimateStayHints,
  getVerbrauchMedien,
  getVerbrauchMedienAusruestungLinks,
  getVerbrauchMessungenForReichweite,
  type VerbrauchClimateStayHint,
} from '@/lib/db/verbrauch'
import { getFaelligkeitenForHub } from '@/lib/db/wartung'
import { getAttentionSnoozes } from '@/lib/db/attention'
import { findCurrentOrNextVacation, type AttentionFeedInput } from '@/lib/attention-feed'
import {
  listSmartSuggestions,
  suggestionAdminOnly,
  suggestionHref,
  type SmartSuggestion,
} from '@/lib/smart-suggestions'
import { findRelevantVacation } from '@/lib/trip-readiness'
import { parseGeoPoint, type GeoPoint } from '@/lib/sonnen-hub-arrival'
import { normalizeCalendarDate, todayInAppTimezone } from '@/lib/app-timezone'
import {
  findHubTravelNav,
  loadTravelNavRouteMatch,
  type HubTravelNavRouteMatch,
} from '@/lib/hub-travel-nav'
import { climateProxyTempForYmd, latFromCampingStays, midYmdBetween } from '@/lib/verbrauch-klima'
import { verbrauchUebersichtCutoffYmd } from '@/lib/verbrauch-uebersicht'
import {
  computeVerbrauchRateStats,
  evaluateReichweite,
  evaluateReichweiteAmpel,
  isVerbrauchMediumRelevant,
  reichweiteReiseTage,
  resolveVerfuegbareMenge,
} from '@/lib/verbrauch-reichweite'
import {
  findVacationsForEndstandReminder,
  formatEndstandMediaList,
} from '@/lib/verbrauch-endstand'

function packingGegenstandIds(items: PackingItem[]): Set<string> {
  return new Set(
    items
      .map((p) => p.gegenstand_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
  )
}

function vacationTitelForSuggestion(s: SmartSuggestion, vacations: Vacation[]): string | null {
  if (s.kind !== 'packing_add') return null
  const fromPayload = String(s.payload.vacation_titel ?? '').trim()
  if (fromPayload) return fromPayload
  const id = String(s.payload.vacation_id ?? s.kontext_id ?? '')
  if (!id) return null
  return vacations.find((v) => v.id === id)?.titel ?? null
}

function latFromClimateHints(
  hints: VerbrauchClimateStayHint[],
  fallbackStays?: VacationCampingStay[],
  homeLat?: number | null
): number | null {
  return (
    latFromCampingStays(hints) ??
    (fallbackStays ? latFromCampingStays(fallbackStays) : null) ??
    homeLat ??
    null
  )
}

async function buildVerbrauchReichweiteItems(
  db: D1Database,
  opts: {
    /** Aktives Team (#403) */
    mandantId: string
    vacation: Vacation
    packingGegenstandIds: Set<string>
    campingStays: VacationCampingStay[]
    homeLat: number | null
    /** full = Kartentexte; light = nur Badge-Keys (weniger CPU, Lat aus Climate-Hints). */
    detail: 'full' | 'light'
    locale?: Locale
  }
): Promise<AttentionFeedInput['verbrauchReichweiteItems']> {
  const [medien, links] = await Promise.all([
    getVerbrauchMedien(db, opts.mandantId, { onlyActive: true }),
    getVerbrauchMedienAusruestungLinks(db, opts.mandantId),
  ])
  if (medien.length === 0 || links.length === 0) return []

  const relevantMedien = medien.filter((m) =>
    isVerbrauchMediumRelevant(m.id, links, opts.packingGegenstandIds)
  )
  if (relevantMedien.length === 0) return []

  const sinceYmd = verbrauchUebersichtCutoffYmd()
  const messungen = await getVerbrauchMessungenForReichweite(db, opts.mandantId, {
    sinceYmd,
    includeUrlaubId: opts.vacation.id,
  })

  const needsSeasonal = relevantMedien.some((m) => m.schluessel === 'petroleum')
  const urlaubIds = new Set<string>()
  urlaubIds.add(opts.vacation.id)
  if (needsSeasonal) {
    for (const m of messungen) {
      if (m.typ === 'petroleum' && m.urlaub_id) urlaubIds.add(m.urlaub_id)
    }
  }

  const climateHints = needsSeasonal
    ? await getVerbrauchClimateStayHints(db, opts.mandantId, [...urlaubIds])
    : new Map<string, VerbrauchClimateStayHint[]>()

  const urlaubTempById = new Map<string, number>()
  for (const vid of urlaubIds) {
    const hints = climateHints.get(vid) ?? []
    const lat = latFromClimateHints(
      hints,
      vid === opts.vacation.id ? opts.campingStays : undefined,
      opts.homeLat
    )
    if (vid === opts.vacation.id) {
      const mid = midYmdBetween(
        opts.vacation.startdatum,
        opts.vacation.enddatum || opts.vacation.startdatum
      )
      urlaubTempById.set(vid, climateProxyTempForYmd(mid, lat))
      continue
    }
    const dated = hints.filter((s) => s.start_datum && s.end_datum)
    if (dated.length > 0) {
      const starts = dated.map((s) => s.start_datum!).sort()
      const ends = dated.map((s) => s.end_datum!).sort()
      const startRaw = starts[0]
      const endRaw = ends[ends.length - 1]
      if (startRaw && endRaw) {
        const start = normalizeCalendarDate(startRaw)
        const end = normalizeCalendarDate(endRaw)
        urlaubTempById.set(vid, climateProxyTempForYmd(midYmdBetween(start, end), lat))
      }
    } else {
      const m = messungen.find((x) => x.urlaub_id === vid && x.messdatum_start)
      if (m?.messdatum_start) {
        const mid = m.messdatum_ende
          ? midYmdBetween(m.messdatum_start, m.messdatum_ende)
          : normalizeCalendarDate(m.messdatum_start)
        urlaubTempById.set(vid, climateProxyTempForYmd(mid, lat))
      }
    }
  }

  const currentHints = climateHints.get(opts.vacation.id) ?? []
  const plannedLat =
    latFromCampingStays(opts.campingStays) ??
    latFromClimateHints(currentHints, undefined, opts.homeLat) ??
    opts.homeLat
  const plannedTempC = climateProxyTempForYmd(
    midYmdBetween(
      opts.vacation.startdatum,
      opts.vacation.enddatum || opts.vacation.startdatum
    ),
    plannedLat
  )
  urlaubTempById.set(opts.vacation.id, plannedTempC)

  const days = reichweiteReiseTage(opts.vacation)
  const items: NonNullable<AttentionFeedInput['verbrauchReichweiteItems']> = []
  const light = opts.detail === 'light'

  for (const medium of relevantMedien) {
    const verfuegbar = resolveVerfuegbareMenge(medium, messungen, opts.vacation.id)
    if (verfuegbar == null) continue

    const stats = computeVerbrauchRateStats(medium, messungen, {
      urlaubTempById,
      plannedTempC,
    })

    if (light) {
      const ampel = evaluateReichweiteAmpel({ verfuegbar, days, stats })
      if (!ampel || ampel === 'ok') continue
      items.push({
        key: `verbrauch-reichweite:${medium.schluessel}:${opts.vacation.id}`,
        title: medium.name,
        reason: '',
        risk: null,
        href: `/tools/verbrauch?medium=${encodeURIComponent(medium.schluessel)}`,
        score: ampel === 'kritisch' ? 520 : 480,
        ampel,
      })
      continue
    }

    const bewertung = evaluateReichweite({ medium, verfuegbar, days, stats, locale: opts.locale })
    if (!bewertung || bewertung.ampel === 'ok') continue

    items.push({
      key: `verbrauch-reichweite:${medium.schluessel}:${opts.vacation.id}`,
      title: bewertung.title,
      reason: bewertung.reason,
      risk: bewertung.risk,
      href: `/tools/verbrauch?medium=${encodeURIComponent(medium.schluessel)}`,
      score: bewertung.ampel === 'kritisch' ? 520 : 480,
      ampel: bewertung.ampel,
    })
  }

  return items
}

async function buildVerbrauchEndstandItems(
  db: D1Database,
  vacations: Vacation[],
  opts: { detail: 'full' | 'light'; locale?: Locale }
): Promise<NonNullable<AttentionFeedInput['verbrauchEndstandItems']>> {
  const sprache = opts.locale ?? DEFAULT_LOCALE
  const t = createTranslator({ locale: sprache, messages: nachrichten(sprache), namespace: 'heute.feed' })
  const today = todayInAppTimezone()
  const candidates = findVacationsForEndstandReminder(vacations, today)
  if (candidates.length === 0) return []

  const open = await getOpenVerbrauchEndstandMessungen(
    db,
    candidates.map((v) => v.id)
  )
  if (open.length === 0) return []

  const byUrlaub = new Map<string, typeof open>()
  for (const m of open) {
    if (!m.urlaub_id) continue
    const list = byUrlaub.get(m.urlaub_id) ?? []
    list.push(m)
    byUrlaub.set(m.urlaub_id, list)
  }

  const items: NonNullable<AttentionFeedInput['verbrauchEndstandItems']> = []
  for (const vacation of candidates) {
    const messungen = byUrlaub.get(vacation.id)
    if (!messungen || messungen.length === 0) continue
    const mediaNames = [...new Set(messungen.map((m) => m.medium_name))]
    const mediaLabel = formatEndstandMediaList(mediaNames, opts.locale)
    const end = normalizeCalendarDate(vacation.enddatum)
    const isLastDay = end === today
    items.push({
      key: `verbrauch-endstand:${vacation.id}`,
      title: t('endstaendeTitel'),
      reason: opts.detail === 'light' ? mediaLabel : `${mediaLabel} · ${vacation.titel}`,
      risk:
        opts.detail === 'light'
          ? null
          : isLastDay
            ? t('endstaendeLetzterTag')
            : t('endstaendeNachRueckkehr'),
      href: '/tools/verbrauch',
      score: isLastDay ? 430 : 450,
      urlaubId: vacation.id,
    })
  }
  return items
}

export async function loadAttentionFeedInput(
  db: D1Database,
  opts: {
    /** Aktives Team (#403) – bisher nur für umgestellte Quellen genutzt (Checklisten) */
    mandantId: string
    includeAdminItems: boolean
    includeWartungItems: boolean
    includeOptimierungItems: boolean
    mitreisenderFilter?: string
    snoozes?: Map<string, string>
    userId?: string
    userPosition?: GeoPoint | null
    /**
     * count = Badge-Zahl ohne Travel-Nav/Tile-Extras.
     * Verbrauch-Reichweite zählt mit, aber über einen schlanken Pfad (IDs + Climate-Hints).
     */
    mode?: 'full' | 'count'
    /** Sprache der Texte (#414) */
    locale?: Locale
  }
): Promise<AttentionFeedInput> {
  const countMode = opts.mode === 'count'
  const full = !countMode
  const vacations = await getVacations(db, opts.mandantId, opts.mitreisenderFilter)
  const relevant = findRelevantVacation(vacations)
  const hubVacation = findCurrentOrNextVacation(vacations)
  const sameHub = !!relevant && !!hubVacation && relevant.id === hubVacation.id
  const needsSonnenContext = countMode && !!hubVacation && !!opts.userPosition
  const needsReichweite = !!(hubVacation ?? relevant)

  const [
    packingItems,
    packStatus,
    hubPackingExtra,
    hubStatusExtra,
    campingStays,
    faelligkeiten,
    checklisten,
    snoozes,
    user,
    optimierungen,
    restzahlungStays,
    suggestionRows,
  ] = await Promise.all([
    relevant ? getPackingItemsForHub(db, opts.mandantId, relevant.id) : Promise.resolve<PackingItem[]>([]),
    relevant ? getPackStatus(db, opts.mandantId, relevant.id) : Promise.resolve<PackStatusData | null>(null),
    // Extra-Hub-Packliste nur im Full-Feed (Tile/Travel)
    full && hubVacation && !sameHub
      ? getPackingItemsForHub(db, opts.mandantId, hubVacation.id)
      : Promise.resolve<PackingItem[] | null>(null),
    full && hubVacation && !sameHub
      ? getPackStatus(db, opts.mandantId, hubVacation.id)
      : Promise.resolve<PackStatusData | null>(null),
    // Stays: Full-Feed (Sonne/Travel/Klima) oder Count nur bei Live-GPS für Sonne
    hubVacation && (full || needsSonnenContext)
      ? getCampingStaysForVacation(db, opts.mandantId, hubVacation.id)
      : Promise.resolve<VacationCampingStay[]>([]),
    opts.includeWartungItems ? getFaelligkeitenForHub(db, opts.mandantId) : Promise.resolve([]),
    getChecklistenHubSummaries(db, opts.mandantId),
    opts.snoozes ? Promise.resolve(opts.snoozes) : getAttentionSnoozes(db, opts.mandantId),
    (full || needsSonnenContext) && opts.userId
      ? getUserById(db, opts.userId)
      : Promise.resolve(null),
    opts.includeOptimierungItems
      ? getOptimierungen(db, opts.mandantId, undefined, { relations: false })
      : Promise.resolve([]),
    getRestzahlungAttentionStays(db, opts.mandantId),
    listSmartSuggestions(db, opts.mandantId, { status: 'open', limit: 8 }),
  ])

  const homeCoords = user ? parseGeoPoint(user.heimat_lat, user.heimat_lng) : null

  let travelNavRastplaetze: Rastplatz[] = []
  let travelNavRouteMatch: HubTravelNavRouteMatch | null = null
  if (full && hubVacation) {
    const hint = findHubTravelNav({
      vacation: hubVacation,
      stays: campingStays,
      homeCoords,
      userPosition: opts.userPosition ?? null,
      todayYmd: todayInAppTimezone(),
    })
    if (hint) {
      const [rast, match] = await Promise.all([
        getRastplaetzeForHub(db, opts.mandantId),
        loadTravelNavRouteMatch(db, opts.userId, hint.segment),
      ])
      travelNavRastplaetze = rast
      travelNavRouteMatch = match
    }
  }

  let verbrauchReichweiteItems: AttentionFeedInput['verbrauchReichweiteItems'] = []
  if (needsReichweite) {
    const reichweiteVacation = hubVacation ?? relevant
    if (reichweiteVacation) {
      let packingIds: Set<string>
      if (hubVacation && relevant && hubVacation.id === relevant.id) {
        packingIds = packingGegenstandIds(packingItems)
      } else if (hubVacation && !sameHub) {
        packingIds = full
          ? packingGegenstandIds(hubPackingExtra ?? [])
          : new Set(await getPackingGegenstandIdsForVacation(db, opts.mandantId, reichweiteVacation.id))
      } else {
        packingIds = packingGegenstandIds(packingItems)
      }

      // Count: keine vollen Stays – Lat kommt aus Climate-Hints (Petroleum).
      const reichweiteStays = full
        ? hubVacation && reichweiteVacation.id === hubVacation.id
          ? campingStays
          : await getCampingStaysForVacation(db, opts.mandantId, reichweiteVacation.id)
        : []

      verbrauchReichweiteItems = await buildVerbrauchReichweiteItems(db, {
        mandantId: opts.mandantId,
        vacation: reichweiteVacation,
        packingGegenstandIds: packingIds,
        campingStays: reichweiteStays,
        homeLat: homeCoords?.lat ?? null,
        detail: full ? 'full' : 'light',
        locale: opts.locale,
      })
    }
  }

  const verbrauchEndstandItems = await buildVerbrauchEndstandItems(db, vacations, {
    detail: full ? 'full' : 'light',
    locale: opts.locale,
  })

  return {
    locale: opts.locale,
    vacations,
    packingItems,
    packStatus,
    hubPackingItems: sameHub || !hubVacation ? packingItems : (hubPackingExtra ?? []),
    hubPackStatus: sameHub || !hubVacation ? packStatus : hubStatusExtra,
    campingStays,
    userPosition: opts.userPosition ?? null,
    homeCoords,
    travelNavRastplaetze,
    travelNavRouteMatch,
    faelligkeiten,
    optimierungen,
    restzahlungStays,
    checklisten,
    snoozes,
    includeAdminItems: opts.includeAdminItems,
    includeWartungItems: opts.includeWartungItems,
    includeOptimierungItems: opts.includeOptimierungItems,
    includeTravelNav: full,
    smartSuggestions: suggestionRows.map((s) => ({
      id: s.id,
      kind: s.kind,
      titel: s.titel,
      begruendung: s.begruendung,
      href: suggestionHref(s),
      adminOnly: suggestionAdminOnly(s.kind),
      vacationTitel: vacationTitelForSuggestion(s, vacations),
    })),
    verbrauchReichweiteItems,
    verbrauchEndstandItems,
  }
}
