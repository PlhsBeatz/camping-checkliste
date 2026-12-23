'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ZeilenSkeleton } from '@/components/list-skeleton'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { BuchungsmailAbsenderCard } from '@/components/integrationen/buchungsmail-absender-card'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Copy,
  Plus,
  Webhook,
  Key,
  RefreshCw,
  MoreVertical,
  ChevronDown,
  Power,
  PowerOff,
  Send,
  Eye,
  Calendar,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { ApiResponse } from '@/lib/api-types'
import { ALL_INTEGRATION_EVENT_TYPES, type IntegrationEventType } from '@/lib/integration-db'
import { formatDateTime as formatLocaleDateTime } from '@/lib/i18n/format'

type TokenRow = {
  id: string
  name: string
  token_prefix: string
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

type WebhookRow = {
  id: string
  name: string
  url: string
  enabled_events: IntegrationEventType[]
  enabled: boolean
  created_at: string
}

type PreviewEndpoint = 'trip-status' | 'open-items' | 'vacations' | 'wartung-status'

type IcalFeedRow = {
  feedKey: string
  label: string
  description: string
  url: string
}

const PREVIEW_ENDPOINTS: { id: PreviewEndpoint; path: string }[] = [
  { id: 'trip-status', path: 'GET /api/integrations/trip-status' },
  { id: 'open-items', path: 'GET /api/integrations/trip-status/open-items' },
  { id: 'vacations', path: 'GET /api/integrations/vacations' },
  { id: 'wartung-status', path: 'GET /api/integrations/wartung-status' },
]

/** Übersetzungsschlüssel (`integrationen.events.*`) je Event-Typ. */
const EVENT_LABEL_KEYS = {
  'de.camping-packliste.packing.progress_changed': 'packingProgress',
  'de.camping-packliste.packing.complete': 'packingComplete',
  'de.camping-packliste.packing.incomplete': 'packingIncomplete',
  'de.camping-packliste.trip.departure_approaching': 'departureApproaching',
  'de.camping-packliste.trip.departure_day': 'departureDay',
  'de.camping-packliste.trip.started': 'tripStarted',
  'de.camping-packliste.trip.ended': 'tripEnded',
  'de.camping-packliste.wartung.reminder': 'wartungReminder',
  'de.camping-packliste.wartung.due': 'wartungDue',
  'de.camping-packliste.integration.test': 'test',
} as const satisfies Record<IntegrationEventType, string>

type DeleteTarget =
  | { kind: 'token'; id: string; name: string }
  | { kind: 'webhook'; id: string; name: string }

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  return formatLocaleDateTime(new Date(iso))
}

function ListRow({
  title,
  subtitle,
  badge,
  onOpen,
  menu,
}: {
  title: string
  subtitle?: string
  badge?: React.ReactNode
  onOpen: () => void
  menu: React.ReactNode
}) {
  return (
    <li className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2.5 text-sm hover:bg-muted/30 transition-colors">
      <button
        type="button"
        onClick={onOpen}
        className="flex-1 min-w-0 text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium truncate">{title}</span>
            {badge}
          </div>
          {subtitle && (
            <p className="text-xs text-muted-foreground truncate mt-0.5">{subtitle}</p>
          )}
        </div>
      </button>
      {menu}
    </li>
  )
}

export default function IntegrationenPage() {
  const ti = useTranslations('integrationen')
  const tc = useTranslations('common')
  const eventLabel = (ev: IntegrationEventType) =>
    ev in EVENT_LABEL_KEYS ? ti(`events.${EVENT_LABEL_KEYS[ev]}`) : ev
  const [tokens, setTokens] = useState<TokenRow[]>([])
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [createTokenOpen, setCreateTokenOpen] = useState(false)
  const [newTokenName, setNewTokenName] = useState('')
  const [createdToken, setCreatedToken] = useState<string | null>(null)

  const [createWebhookOpen, setCreateWebhookOpen] = useState(false)
  const [newWebhookName, setNewWebhookName] = useState('')
  const [newWebhookUrl, setNewWebhookUrl] = useState('')
  const [createdWebhookSecret, setCreatedWebhookSecret] = useState<string | null>(null)
  const [selectedEvents, setSelectedEvents] = useState<IntegrationEventType[]>([
    ...ALL_INTEGRATION_EVENT_TYPES,
  ])

  const [detailToken, setDetailToken] = useState<TokenRow | null>(null)
  const [detailWebhook, setDetailWebhook] = useState<WebhookRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)

  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewEndpoint, setPreviewEndpoint] = useState<PreviewEndpoint>('trip-status')
  const [previewJson, setPreviewJson] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [icalFeeds, setIcalFeeds] = useState<IcalFeedRow[]>([])
  const [icalLoading, setIcalLoading] = useState(true)

  const loadCalendarFeeds = useCallback(async () => {
    setIcalLoading(true)
    try {
      const res = await fetch('/api/integrations/calendar-token')
      const json = (await res.json()) as ApiResponse<{
        feeds: IcalFeedRow[]
      }>
      if (json.success && json.data?.feeds) {
        setIcalFeeds(json.data.feeds)
      } else if (json.error) {
        setMessage(json.error)
      }
    } catch {
      setMessage(ti('calendarLoadFailed'))
    } finally {
      setIcalLoading(false)
    }
  }, [ti])

  const loadData = useCallback(async () => {
    try {
      const [tokRes, whRes] = await Promise.all([
        fetch('/api/integrations/tokens'),
        fetch('/api/integrations/webhooks'),
      ])
      const tokJson = (await tokRes.json()) as ApiResponse<TokenRow[]>
      const whJson = (await whRes.json()) as ApiResponse<WebhookRow[]>
      if (tokJson.success && tokJson.data) {
        setTokens(tokJson.data.filter((t) => !t.revoked_at))
      } else if (tokJson.error) {
        setMessage(tokJson.error)
      }
      if (whJson.success && whJson.data) {
        setWebhooks(whJson.data)
      } else if (whJson.error && !tokJson.error) {
        setMessage(whJson.error)
      }
    } catch {
      setMessage(ti('dataLoadFailed'))
    }
  }, [ti])

  useEffect(() => {
    void loadData()
    void loadCalendarFeeds()
  }, [loadData, loadCalendarFeeds])

  const loadPreview = useCallback(async (endpoint: PreviewEndpoint) => {
    setPreviewLoading(true)
    try {
      const res = await fetch(
        `/api/integrations/preview?endpoint=${encodeURIComponent(endpoint)}`
      )
      const json = (await res.json()) as ApiResponse<unknown>
      if (json.success && json.data !== undefined) {
        setPreviewJson(JSON.stringify(json.data, null, 2))
      } else {
        setPreviewJson(json.error ? JSON.stringify({ error: json.error }, null, 2) : null)
      }
    } catch {
      setPreviewJson(null)
      setMessage(ti('previewLoadFailed'))
    } finally {
      setPreviewLoading(false)
    }
  }, [ti])

  useEffect(() => {
    if (previewOpen) void loadPreview(previewEndpoint)
  }, [previewOpen, previewEndpoint, loadPreview])

  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text)
    setMessage(ti('copied'))
  }

  const rotateCalendarToken = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch('/api/integrations/calendar-token', { method: 'POST' })
      const json = (await res.json()) as ApiResponse<{ feeds: IcalFeedRow[] }>
      if (json.success && json.data?.feeds) {
        setIcalFeeds(json.data.feeds)
        setMessage(ti('calendarRotated'))
      } else {
        setMessage(apiFehlertext(json) ?? ti('calendarRotateFailed'))
      }
    } catch {
      setMessage(ti('calendarRotateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const resetCreateTokenForm = () => {
    setNewTokenName('')
    setCreatedToken(null)
  }

  const resetCreateWebhookForm = () => {
    setNewWebhookName('')
    setNewWebhookUrl('')
    setCreatedWebhookSecret(null)
    setSelectedEvents([...ALL_INTEGRATION_EVENT_TYPES])
  }

  const createToken = async () => {
    if (!newTokenName.trim()) return
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch('/api/integrations/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newTokenName.trim() }),
      })
      const json = (await res.json()) as ApiResponse<{ token: string }>
      if (json.success && json.data?.token) {
        setCreatedToken(json.data.token)
        await loadData()
      } else {
        setMessage(apiFehlertext(json) ?? tc('createError'))
      }
    } catch {
      setMessage(ti('tokenCreateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const revokeToken = async (id: string) => {
    setBusy(true)
    try {
      await fetch(`/api/integrations/tokens?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      setDetailToken(null)
      await loadData()
      setMessage(ti('tokenRevoked'))
    } finally {
      setBusy(false)
    }
  }

  const createWebhook = async () => {
    if (!newWebhookName.trim() || !newWebhookUrl.trim()) return
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch('/api/integrations/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newWebhookName.trim(),
          url: newWebhookUrl.trim(),
          enabled_events: selectedEvents,
        }),
      })
      const json = (await res.json()) as ApiResponse<{ signing_secret: string }>
      if (json.success && json.data?.signing_secret) {
        setCreatedWebhookSecret(json.data.signing_secret)
        await loadData()
      } else {
        setMessage(apiFehlertext(json) ?? tc('createError'))
      }
    } catch {
      setMessage(ti('webhookCreateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const deleteWebhook = async (id: string) => {
    setBusy(true)
    try {
      await fetch(`/api/integrations/webhooks?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      setDetailWebhook(null)
      await loadData()
      setMessage(ti('webhookDeleted'))
    } finally {
      setBusy(false)
    }
  }

  const testWebhook = async (id: string) => {
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch('/api/integrations/webhooks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'test' }),
      })
      const json = (await res.json()) as ApiResponse<{ success: boolean; error: string | null }>
      if (json.success && json.data?.success) {
        setMessage(ti('testSuccess'))
      } else {
        setMessage(json.data?.error ?? apiFehlertext(json) ?? ti('testFailed'))
      }
    } catch {
      setMessage(ti('testFailed'))
    } finally {
      setBusy(false)
    }
  }

  const toggleWebhookEnabled = async (wh: WebhookRow) => {
    setBusy(true)
    try {
      await fetch('/api/integrations/webhooks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: wh.id, enabled: !wh.enabled }),
      })
      await loadData()
      if (detailWebhook?.id === wh.id) {
        setDetailWebhook({ ...wh, enabled: !wh.enabled })
      }
      setMessage(wh.enabled ? ti('webhookDisabled') : ti('webhookEnabled'))
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    if (deleteTarget.kind === 'token') await revokeToken(deleteTarget.id)
    else await deleteWebhook(deleteTarget.id)
    setDeleteTarget(null)
  }

  const tokenMenu = (t: TokenRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="shrink-0" aria-label={tc('actions')}>
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setDetailToken(t)}>
          <Eye className="h-4 w-4 mr-2" />
          {tc('details')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onClick={() => setDeleteTarget({ kind: 'token', id: t.id, name: t.name })}
        >
          {ti('revoke')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const webhookMenu = (wh: WebhookRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="shrink-0" aria-label={tc('actions')}>
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setDetailWebhook(wh)}>
          <Eye className="h-4 w-4 mr-2" />
          {tc('details')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => testWebhook(wh.id)} disabled={busy || !wh.enabled}>
          <Send className="h-4 w-4 mr-2" />
          {ti('sendTest')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => toggleWebhookEnabled(wh)} disabled={busy}>
          {wh.enabled ? (
            <>
              <PowerOff className="h-4 w-4 mr-2" />
              {tc('disable')}
            </>
          ) : (
            <>
              <Power className="h-4 w-4 mr-2" />
              {tc('enable')}
            </>
          )}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onClick={() => setDeleteTarget({ kind: 'webhook', id: wh.id, name: wh.name })}
        >
          {tc('delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <>
      <ConfigPageLayout requireSystemAdmin>
        <div className="space-y-6 pb-6">
            {message && (
              <div className="rounded-md border bg-card px-4 py-3 text-sm flex items-start justify-between gap-2">
                <span>{message}</span>
                <Button variant="ghost" size="sm" className="shrink-0 h-7" onClick={() => setMessage(null)}>
                  {ti('ok')}
                </Button>
              </div>
            )}

            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-4">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Key className="h-5 w-5" />
                    {ti('apiTitle')}
                  </CardTitle>
                  <CardDescription className="mt-1.5">
                    {ti.rich('apiDescription', {
                      code: (chunks) => <code className="text-xs">{chunks}</code>,
                    })}
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    resetCreateTokenForm()
                    setCreateTokenOpen(true)
                  }}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  {ti('createToken')}
                </Button>
              </CardHeader>
              <CardContent className="space-y-0">
                {tokens.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">{ti('noTokens')}</p>
                ) : (
                  <ul className="space-y-2">
                    {tokens.map((t) => (
                      <ListRow
                        key={t.id}
                        title={t.name}
                        subtitle={`${t.token_prefix}…`}
                        onOpen={() => setDetailToken(t)}
                        menu={tokenMenu(t)}
                      />
                    ))}
                  </ul>
                )}

                <Collapsible open={previewOpen} onOpenChange={setPreviewOpen}>
                  <div className="mt-6 -mx-6 border-t bg-muted/20 rounded-b-lg">
                    <CollapsibleTrigger asChild>
                      <button
                        type="button"
                        className="w-full text-left px-6 py-4 flex items-center justify-between gap-2 hover:bg-muted/40 transition-colors"
                      >
                        <div>
                          <p className="font-medium text-sm flex items-center gap-2">
                            <Eye className="h-4 w-4 text-muted-foreground" />
                            {ti('previewTitle')}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {ti('previewDescription')}
                          </p>
                        </div>
                        <ChevronDown
                          className={cn(
                            'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                            previewOpen && 'rotate-180'
                          )}
                        />
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="px-6 pb-6 pt-0 space-y-3 border-t border-border/60">
                        <div className="pt-4">
                          <Label className="text-xs text-muted-foreground block">{ti('endpoint')}</Label>
                          <div className="flex flex-wrap gap-3 items-center mt-1.5">
                            <div className="flex-1 min-w-[200px] max-w-md">
                              <select
                                id="preview-endpoint"
                                value={previewEndpoint}
                                onChange={(e) =>
                                  setPreviewEndpoint(e.target.value as PreviewEndpoint)
                                }
                                className="flex h-9 w-full rounded-md border border-input bg-field px-3 py-2 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring"
                              >
                                {PREVIEW_ENDPOINTS.map((ep) => (
                                  <option key={ep.id} value={ep.id}>
                                    {ti(`preview.${ep.id}`)}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              className="shrink-0"
                              onClick={() => loadPreview(previewEndpoint)}
                              disabled={previewLoading}
                            >
                              <RefreshCw
                                className={cn('h-4 w-4 mr-1', previewLoading && 'animate-spin')}
                              />
                              {ti('refresh')}
                            </Button>
                          </div>
                          <p className="text-xs text-muted-foreground mt-1.5 font-mono">
                            {PREVIEW_ENDPOINTS.find((e) => e.id === previewEndpoint)?.path}
                          </p>
                        </div>
                        <pre className="text-xs bg-slate-950 text-slate-50 rounded-lg p-3 overflow-auto max-h-96">
                          {previewLoading
                            ? tc('loading')
                            : previewJson ?? ti('noData')}
                        </pre>
                        <p className="text-xs text-muted-foreground">
                          {ti.rich('docs', { code: (chunks) => <code>{chunks}</code> })}
                        </p>
                      </div>
                    </CollapsibleContent>
                  </div>
                </Collapsible>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-4">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Calendar className="h-5 w-5" />
                    {ti('icalTitle')}
                  </CardTitle>
                  <CardDescription className="mt-1.5">
                    {ti('icalDescription')}
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  disabled={busy || icalLoading}
                  onClick={() => void rotateCalendarToken()}
                >
                  <RefreshCw className="h-4 w-4 mr-1" />
                  {ti('rotateToken')}
                </Button>
              </CardHeader>
              <CardContent>
                {icalLoading ? (
                  <ZeilenSkeleton label={ti('icalLoading')} />
                ) : icalFeeds.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">
                    {ti('icalEmpty')}
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {icalFeeds.map((feed) => (
                      <li
                        key={feed.feedKey}
                        className="rounded-lg border bg-card px-3 py-2.5 text-sm space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium">{feed.label}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {feed.description}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                            onClick={() => copyText(feed.url)}
                          >
                            <Copy className="h-4 w-4 mr-1" />
                            {ti('url')}
                          </Button>
                        </div>
                        <p className="text-xs font-mono text-muted-foreground break-all">
                          {feed.url}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-4">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Webhook className="h-5 w-5" />
                    {ti('webhooksTitle')}
                  </CardTitle>
                  <CardDescription className="mt-1.5">
                    {ti('webhooksDescription')}
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    resetCreateWebhookForm()
                    setCreateWebhookOpen(true)
                  }}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  {ti('addWebhook')}
                </Button>
              </CardHeader>
              <CardContent>
                {webhooks.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">{ti('noWebhooks')}</p>
                ) : (
                  <ul className="space-y-2">
                    {webhooks.map((wh) => (
                      <ListRow
                        key={wh.id}
                        title={wh.name}
                        badge={
                          <Badge variant={wh.enabled ? 'default' : 'secondary'} className="text-xs">
                            {wh.enabled ? tc('active') : tc('inactive')}
                          </Badge>
                        }
                        onOpen={() => setDetailWebhook(wh)}
                        menu={webhookMenu(wh)}
                      />
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <BuchungsmailAbsenderCard />
        </div>
      </ConfigPageLayout>

      {/* Token erstellen */}
      <ResponsiveModal
        open={createTokenOpen}
        onOpenChange={(open) => {
          setCreateTokenOpen(open)
          if (!open) resetCreateTokenForm()
        }}
        title={createdToken ? ti('tokenCreated') : ti('createApiToken')}
        description={createdToken ? ti('tokenCopyHint') : ti('tokenNameHint')}
      >
        {createdToken ? (
          <div className="space-y-4">
            <div className="rounded-lg border bg-amber-50 p-3 flex gap-2">
              <code className="flex-1 break-all text-sm">{createdToken}</code>
              <Button aria-label={ti('copyToken')} variant="outline" size="icon" onClick={() => copyText(createdToken)}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <Button className="w-full" onClick={() => setCreateTokenOpen(false)}>
              {tc('done')}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <Label htmlFor="token-name">{ti('name')}</Label>
              <Input
                id="token-name"
                value={newTokenName}
                onChange={(e) => setNewTokenName(e.target.value)}
                placeholder={ti('tokenNamePlaceholder')}
                className="mt-1.5"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button variant="outline" onClick={() => setCreateTokenOpen(false)} disabled={busy}>
                {tc('cancel')}
              </Button>
              <Button onClick={createToken} disabled={busy || !newTokenName.trim()}>
                {tc('createSubmit')}
              </Button>
            </div>
          </div>
        )}
      </ResponsiveModal>

      {/* Webhook erstellen */}
      <ResponsiveModal
        open={createWebhookOpen}
        onOpenChange={(open) => {
          setCreateWebhookOpen(open)
          if (!open) resetCreateWebhookForm()
        }}
        title={createdWebhookSecret ? ti('webhookCreated') : ti('addWebhook')}
        description={createdWebhookSecret ? ti('secretCopyHint') : ti('webhookUrlHint')}
        contentClassName="max-h-[85vh]"
      >
        {createdWebhookSecret ? (
          <div className="space-y-4">
            <div className="rounded-lg border bg-amber-50 p-3 flex gap-2">
              <code className="flex-1 break-all text-sm">{createdWebhookSecret}</code>
              <Button aria-label={ti('copySecret')} variant="outline" size="icon" onClick={() => copyText(createdWebhookSecret)}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <Button className="w-full" onClick={() => setCreateWebhookOpen(false)}>
              {tc('done')}
            </Button>
          </div>
        ) : (
          <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
            <div>
              <Label htmlFor="wh-name">{ti('name')}</Label>
              <Input
                id="wh-name"
                value={newWebhookName}
                onChange={(e) => setNewWebhookName(e.target.value)}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="wh-url">{ti('webhookUrl')}</Label>
              <Input
                id="wh-url"
                value={newWebhookUrl}
                onChange={(e) => setNewWebhookUrl(e.target.value)}
                placeholder="https://hooks.nabu.casa/…"
                className="mt-1.5"
              />
            </div>
            <div>
              <Label className="mb-2 block">{ti('eventsLabel')}</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {ALL_INTEGRATION_EVENT_TYPES.filter(
                  (e) => e !== 'de.camping-packliste.integration.test'
                ).map((ev) => (
                  <label key={ev} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={selectedEvents.includes(ev)}
                      onCheckedChange={(checked) => {
                        setSelectedEvents((prev) =>
                          checked ? [...prev, ev] : prev.filter((x) => x !== ev)
                        )
                      }}
                    />
                    {eventLabel(ev)}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setCreateWebhookOpen(false)} disabled={busy}>
                {tc('cancel')}
              </Button>
              <Button
                onClick={createWebhook}
                disabled={busy || !newWebhookName.trim() || !newWebhookUrl.trim()}
              >
                {tc('createSubmit')}
              </Button>
            </div>
          </div>
        )}
      </ResponsiveModal>

      {/* Token Details */}
      <ResponsiveModal
        open={!!detailToken}
        onOpenChange={(open) => !open && setDetailToken(null)}
        title={detailToken?.name ?? ti('token')}
        description={ti('tokenDetails')}
      >
        {detailToken && (
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-muted-foreground">{ti('prefix')}</dt>
              <dd className="font-mono mt-0.5">{detailToken.token_prefix}…</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{ti('created')}</dt>
              <dd className="mt-0.5">{formatDateTime(detailToken.created_at)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{ti('lastUsed')}</dt>
              <dd className="mt-0.5">{formatDateTime(detailToken.last_used_at)}</dd>
            </div>
          </dl>
        )}
      </ResponsiveModal>

      {/* Webhook Details */}
      <ResponsiveModal
        open={!!detailWebhook}
        onOpenChange={(open) => !open && setDetailWebhook(null)}
        title={detailWebhook?.name ?? ti('webhook')}
        description={ti('webhookConfig')}
        contentClassName="max-h-[85vh]"
      >
        {detailWebhook && (
          <div className="space-y-3 text-sm max-h-[60vh] overflow-y-auto">
            <div>
              <p className="text-muted-foreground text-xs">{ti('status')}</p>
              <Badge variant={detailWebhook.enabled ? 'default' : 'secondary'} className="mt-1">
                {detailWebhook.enabled ? tc('active') : tc('inactive')}
              </Badge>
            </div>
            <div>
              <p className="text-muted-foreground text-xs">{ti('url')}</p>
              <p className="font-mono text-xs break-all mt-1">{detailWebhook.url}</p>
            </div>
            <div>
              <p className="text-muted-foreground text-xs">{ti('created')}</p>
              <p className="mt-0.5">{formatDateTime(detailWebhook.created_at)}</p>
            </div>
            <div>
              <p className="text-muted-foreground text-xs mb-1">{ti('eventsLabel')}</p>
              <ul className="space-y-1">
                {detailWebhook.enabled_events.map((ev) => (
                  <li key={ev} className="text-xs">
                    {eventLabel(ev)}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </ResponsiveModal>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={deleteTarget?.kind === 'token' ? ti('revokeTitle') : ti('deleteTitle')}
        description={
          deleteTarget
            ? ti('deleteConfirm', { name: deleteTarget.name, kind: deleteTarget.kind })
            : ''
        }
        confirmLabel={deleteTarget?.kind === 'token' ? ti('revoke') : tc('delete')}
        loadingLabel={deleteTarget?.kind === 'token' ? ti('revoking') : tc('deleting')}
        onConfirm={handleConfirmDelete}
        isLoading={busy}
      />
    </>
  )
}
