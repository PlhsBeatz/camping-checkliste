import { NextResponse } from 'next/server'
import { createTranslator } from 'next-intl'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { D1Database } from '@cloudflare/workers-types'
import type { CloudflareEnv } from '@/lib/db/client'
import { requireFaehigkeit } from '@/lib/api-auth'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import type { UserRole } from '@/lib/user-roles'
import { canManageSuggestions, canPackForAll } from '@/lib/faehigkeiten'
import { isSnoozePresetDays } from '@/lib/attention-snooze'
import { applySmartSuggestionAccept } from '@/lib/smart-suggestion-actions'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import {
  countOpenSmartSuggestions,
  getSmartSuggestionById,
  listSmartSuggestions,
  setSmartSuggestionStatus,
  snoozeSmartSuggestion,
  suggestionAdminOnly,
  type SmartSuggestion,
  type SmartSuggestionKind,
  SMART_SUGGESTION_KINDS,
} from '@/lib/smart-suggestions'
import { ApiError, legacyNull, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { nachrichten } from '@/lib/i18n/messages'
import { z } from 'zod'

const actionSchema = z.object({
  action: zText(50).nullish().transform(legacyNull),
  id: zOptId.nullish().transform(legacyNull),
  days: z.number().int().min(0).max(3650).nullish().transform(legacyNull),
  url: zText(2000).nullish().transform(legacyNull),
})

const listQuery = z.object({
  count: z.string().optional(),
  id: zOptId.optional(),
  kind: zText(50).optional(),
  kontextId: zOptId.optional(),
  status: zText(20).optional(),
})

/** Urlaub, auf den sich ein Pack-Vorschlag bezieht (sonst null) */
function suggestionUrlaubId(s: SmartSuggestion): string | null {
  if (s.kind !== 'packing_add' && s.kind !== 'packing_copack') return null
  return String(s.payload.vacation_id ?? s.kontext_id ?? '') || null
}

/**
 * Sichtbarkeit für Nicht-Admins: keine Admin-Vorschläge und Pack-Vorschläge nur für Urlaube,
 * an denen der eigene Mitreisende teilnimmt (eine D1-Abfrage, nur wenn nötig).
 */
async function visibleFor(
  db: D1Database,
  userContext: { role: UserRole; mitreisenderId: string | null; mandantId: string },
  items: SmartSuggestion[]
): Promise<SmartSuggestion[]> {
  if (canManageSuggestions(userContext)) return items
  const ohneAdmin = items.filter((s) => !suggestionAdminOnly(s.kind))
  if (!ohneAdmin.some((s) => suggestionUrlaubId(s))) return ohneAdmin
  let eigene = new Set<string>()
  if (userContext.mitreisenderId) {
    const rows = await db
      .prepare('SELECT urlaub_id FROM urlaub_mitreisende WHERE mitreisender_id = ? AND mandant_id = ?')
      .bind(userContext.mitreisenderId, userContext.mandantId)
      .all<{ urlaub_id: string }>()
    eigene = new Set((rows.results ?? []).map((r) => r.urlaub_id))
  }
  return ohneAdmin.filter((s) => {
    const urlaubId = suggestionUrlaubId(s)
    return !urlaubId || eigene.has(urlaubId)
  })
}

function isKind(v: string): v is SmartSuggestionKind {
  return (SMART_SUGGESTION_KINDS as readonly string[]).includes(v)
}

async function attachVacationTitles(
  db: D1Database,
  mandantId: string,
  items: SmartSuggestion[]
): Promise<void> {
  const ids = [
    ...new Set(
      items
        .filter(
          (s) =>
            (s.kind === 'packing_add' || s.kind === 'packing_copack') &&
            !String(s.payload.vacation_titel ?? '').trim()
        )
        .map((s) => String(s.payload.vacation_id ?? s.kontext_id ?? ''))
        .filter(Boolean)
    ),
  ]
  if (ids.length === 0) return
  const placeholders = ids.map(() => '?').join(',')
  const rows = await db
    .prepare(`SELECT id, titel FROM urlaube WHERE mandant_id = ? AND id IN (${placeholders})`)
    .bind(mandantId, ...ids)
    .all<{ id: string; titel: string }>()
  const titles = new Map((rows.results ?? []).map((r) => [r.id, r.titel]))
  for (const s of items) {
    if (s.kind !== 'packing_add' && s.kind !== 'packing_copack') continue
    if (String(s.payload.vacation_titel ?? '').trim()) continue
    const id = String(s.payload.vacation_id ?? s.kontext_id ?? '')
    const titel = titles.get(id)
    if (titel) s.payload = { ...s.payload, vacation_titel: titel }
  }
}

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    if (query.count === '1') {
      const count = await countOpenSmartSuggestions(db, tenant.id)
      return NextResponse.json({ success: true, data: { count } })
    }
    const id = query.id?.trim()
    if (id) {
      const one = await getSmartSuggestionById(db, tenant.id, id)
      const visible = one ? await visibleFor(db, userContext, [one]) : []
      await attachVacationTitles(db, tenant.id, visible)
      return NextResponse.json({ success: true, data: visible })
    }
    const kindRaw = query.kind
    const kind = kindRaw && isKind(kindRaw) ? kindRaw : undefined
    const kontextId = query.kontextId ?? undefined
    const status = query.status === 'all' ? undefined : 'open'
    const items = await listSmartSuggestions(db, tenant.id, { status, kind, kontextId })
    const visible = await visibleFor(db, userContext, items)
    await attachVacationTitles(db, tenant.id, visible)
    return NextResponse.json({ success: true, data: visible })
  },
  { modul: 'vorschlaege', route: 'GET /api/suggestions', query: listQuery }
)

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    if (!body.id || !body.action) {
      return apiErrorResponse(400, 'validation', 'id und action erforderlich')
    }
    const suggestion = await getSmartSuggestionById(db, tenant.id, body.id)
    if (!suggestion) throw new ApiError(404, 'not_found', 'Vorschlag nicht gefunden')
    if (suggestionAdminOnly(suggestion.kind)) {
      const err = requireFaehigkeit(canManageSuggestions)(userContext)
      if (err) return err
    }
    // Pack-Vorschläge ändern die Packliste eines Urlaubs → Zugriff auf diesen Urlaub nötig.
    // Admins ausgenommen, damit sie Vorschläge zu gelöschten Urlauben noch verwerfen können.
    const urlaubId = suggestionUrlaubId(suggestion)
    if (urlaubId && !canPackForAll(userContext)) {
      const zugriff = await requireUrlaubZugriff(db, userContext, urlaubId)
      if (!zugriff.packen) {
        return apiErrorResponse(403, 'forbidden', 'Das darfst du in diesem Team nicht.')
      }
    }

    if (body.action === 'dismiss') {
      const updated = await setSmartSuggestionStatus(db, tenant.id, suggestion.id, 'dismissed')
      return NextResponse.json({ success: true, data: updated })
    }
    if (body.action === 'snooze') {
      const days = body.days ?? 7
      if (!isSnoozePresetDays(days) && days !== 7 && days !== 14 && days !== 30) {
        return apiErrorResponse(400, 'validation', 'Ungültige Snooze-Dauer')
      }
      const updated = await snoozeSmartSuggestion(db, tenant.id, suggestion.id, days)
      return NextResponse.json({ success: true, data: updated })
    }
    if (body.action === 'accept') {
      const result = await applySmartSuggestionAccept(db, tenant.id, suggestion, {
        url: body.url?.trim() || null,
      })
      if (!result.ok) {
        const t = createTranslator({
          locale: userContext.sprache,
          messages: nachrichten(userContext.sprache),
          namespace: 'vorschlaege.fehler',
        })
        return apiErrorResponse(400, 'validation', t(result.fehler))
      }
      if (suggestion.kind === 'packing_add' || suggestion.kind === 'packing_copack') {
        const vacationId = String(suggestion.payload.vacation_id ?? suggestion.kontext_id ?? '')
        if (vacationId) {
          const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
          await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
          await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
        }
      }
      const updated = await getSmartSuggestionById(db, tenant.id, suggestion.id)
      return NextResponse.json({ success: true, data: updated })
    }
    return apiErrorResponse(400, 'validation', 'Unbekannte action')
  },
  { modul: 'vorschlaege', route: 'POST /api/suggestions', schema: actionSchema }
)
