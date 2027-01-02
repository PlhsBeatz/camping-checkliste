'use client'

import { ZeilenSkeleton } from '@/components/list-skeleton'
import { apiFehlertext } from '@/lib/api-fehlertext'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import type { ApiResponse } from '@/lib/api-types'
import type { FeedbackStatus, FeedbackType } from '@/lib/github-feedback'
import {
  FEEDBACK_PUSH_SETTINGS_HREF,
  feedbackNotifySummaryKey,
  type FeedbackNotifyMode,
  type UserPushSettings,
} from '@/lib/push-settings'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { usePushSubscribe } from '@/hooks/use-push-subscribe'
import {
  FeedbackStatusBadge,
  FeedbackTypeLabel,
} from '@/components/feedback-status-badge'
import { FeedbackNotifyModeRadios } from '@/components/feedback-notify-mode-radios'
import { Bell, ChevronRight } from 'lucide-react'
import { formatDate } from '@/lib/i18n/format'

type MineItem = {
  id: string
  issueNumber: number
  title: string
  type: FeedbackType
  status: FeedbackStatus
  statusLabel: string
  createdAt: string
}

type DetailItem = MineItem & {
  description: string
}

type PushSettingsData = UserPushSettings & { browserSubscribed: boolean }

function formatCreatedAt(iso: string): string {
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`)
  if (Number.isNaN(d.getTime())) return iso
  return formatDate(d, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

async function savePushSettings(next: UserPushSettings): Promise<PushSettingsData | null> {
  const res = await fetch('/api/profile/push-settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(next),
  })
  const json = (await res.json()) as ApiResponse<PushSettingsData>
  if (!json.success || !json.data) return null
  return json.data
}

const EMPTY_MINE: MineItem[] = []

export function FeedbackPage() {
  const t = useTranslations('feedback')
  const tPush = useTranslations('push')
  const tc = useTranslations('common')
  const pushSubscribe = usePushSubscribe()
  const [type, setType] = useState<FeedbackType>('bug')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [pageSuccess, setPageSuccess] = useState<string | null>(null)

  const queryClient = useQueryClient()
  const mineQuery = useQuery({
    queryKey: queryKeys.feedback.mine,
    queryFn: () => fetchApiData<MineItem[]>('/api/feedback/mine', { credentials: 'include' }),
  })
  const mine = mineQuery.data ?? EMPTY_MINE
  const mineLoading = mineQuery.isFetching && !mineQuery.data
  const mineError = mineQuery.isError ? t('mineLoadFailed') : null

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailItem | null>(null)

  const { data: pushSettings = null } = useQuery({
    queryKey: queryKeys.profile.pushSettings,
    queryFn: () =>
      fetchApiData<PushSettingsData>('/api/profile/push-settings', { credentials: 'include' }),
  })
  const setPushSettings = (next: PushSettingsData) =>
    queryClient.setQueryData(queryKeys.profile.pushSettings, next)
  const [notifyPromptOpen, setNotifyPromptOpen] = useState(false)
  const [promptMode, setPromptMode] = useState<FeedbackNotifyMode>('done')
  const [promptSaving, setPromptSaving] = useState(false)
  const [promptError, setPromptError] = useState<string | null>(null)

  const resetForm = () => {
    setType('bug')
    setTitle('')
    setDescription('')
    setFormError(null)
  }

  const refetchMine = mineQuery.refetch
  const loadMine = useCallback(async () => {
    await refetchMine()
  }, [refetchMine])

  const openDetail = async (submissionId: string) => {
    setDetailOpen(true)
    setDetail(null)
    setDetailError(null)
    setDetailLoading(true)
    try {
      const res = await fetch(`/api/feedback/mine/${encodeURIComponent(submissionId)}`, {
        credentials: 'include',
      })
      const json = (await res.json()) as ApiResponse<DetailItem>
      if (!json.success || !json.data) {
        setDetailError(apiFehlertext(json) ?? t('detailLoadFailed'))
        return
      }
      setDetail(json.data)
    } catch {
      setDetailError(t('detailLoadFailed'))
    } finally {
      setDetailLoading(false)
    }
  }

  // Deep-Link aus der Push-Benachrichtigung: ?meldung=<id> öffnet die Meldung direkt im Modal
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const deepLinkId = searchParams.get('meldung')?.trim() || null
  const handledDeepLink = useRef<string | null>(null)
  useEffect(() => {
    if (!deepLinkId || handledDeepLink.current === deepLinkId) return
    handledDeepLink.current = deepLinkId
    void openDetail(deepLinkId)
    // openDetail setzt nur State – bewusst nur bei neuer ID ausführen
  }, [deepLinkId])

  const handleDetailOpenChange = (open: boolean) => {
    setDetailOpen(open)
    if (!open && deepLinkId) {
      handledDeepLink.current = null
      router.replace(pathname, { scroll: false })
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setPageSuccess(null)
    setSubmitting(true)
    const isFirstSubmission = mine.length === 0
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, type }),
      })
      const json = (await res.json()) as ApiResponse<{ issueNumber: number }>
      if (!res.ok || !json.success) {
        setFormError(apiFehlertext(json) ?? t('sendFailed'))
        return
      }
      setPageSuccess(
        json.data?.issueNumber
          ? t('thanksNumber', { number: json.data.issueNumber })
          : t('thanks')
      )
      resetForm()
      await loadMine()
      if (isFirstSubmission) {
        setPromptMode(pushSettings?.feedbackNotifyMode ?? 'done')
        setPromptError(null)
        setNotifyPromptOpen(true)
      }
    } catch {
      setFormError(t('sendFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  const dismissNotifyPrompt = () => {
    setNotifyPromptOpen(false)
    setPromptError(null)
  }

  const enableNotifyFromPrompt = async () => {
    if (!pushSettings) {
      setPromptError(tPush('settings.loadFailed'))
      return
    }
    setPromptSaving(true)
    setPromptError(null)
    try {
      let next: UserPushSettings = {
        ...pushSettings,
        feedbackMeldungen: true,
        feedbackNotifyMode: promptMode,
      }

      if (!pushSettings.enabled) {
        if (!pushSubscribe.supported) {
          setPromptError(tPush('settings.unsupported'))
          setPromptSaving(false)
          return
        }
        const subscribed =
          pushSubscribe.subscribed || (await pushSubscribe.subscribe())
        if (!subscribed) {
          setPromptError(
            pushSubscribe.lastError ?? tPush('settings.subscribeFailed')
          )
          setPromptSaving(false)
          return
        }
        next = { ...next, enabled: true }
      }

      const saved = await savePushSettings(next)
      if (!saved) {
        setPromptError(tc('saveFailed'))
        return
      }
      setPushSettings(saved)
      setNotifyPromptOpen(false)
    } catch {
      setPromptError(tc('saveFailed'))
    } finally {
      setPromptSaving(false)
    }
  }

  const notifySummaryKey = pushSettings != null ? feedbackNotifySummaryKey(pushSettings) : null
  const notifySummary =
    notifySummaryKey == null
      ? null
      : notifySummaryKey === 'off'
        ? tPush('feedbackMode.off')
        : tPush(`feedbackMode.${notifySummaryKey}.label`)

  return (
    <div className="space-y-6">
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle>{t('form.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t('form.intro')}
            </p>
            <div className="space-y-2">
              <Label>{t('form.kind')}</Label>
              <RadioGroup
                value={type}
                onValueChange={(v) => setType(v as FeedbackType)}
                className="flex flex-col sm:flex-row gap-3"
              >
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <RadioGroupItem value="bug" id="feedback-bug" />
                  {t('type.bug')}
                </label>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <RadioGroupItem value="enhancement" id="feedback-enhancement" />
                  {t('type.enhancement')}
                </label>
              </RadioGroup>
            </div>
            <div className="space-y-2">
              <Label htmlFor="feedback-title">{t('form.titleLabel')}</Label>
              <Input
                id="feedback-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder={t('form.titlePlaceholder')}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="feedback-description">{t('form.description')}</Label>
              <Textarea
                id="feedback-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={4000}
                rows={5}
                placeholder={
                  type === 'bug'
                    ? t('form.bugPlaceholder')
                    : t('form.enhancementPlaceholder')
                }
                required
              />
            </div>
            {formError && <p className="text-sm text-destructive">{formError}</p>}
            {pageSuccess && <p className="text-sm text-emerald-700">{pageSuccess}</p>}
            <div className="flex justify-end pt-1">
              <Button type="submit" disabled={submitting}>
                {submitting ? t('form.sending') : t('form.submit')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle>{t('mine.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {notifySummary && mine.length > 0 && (
            <Link
              href={FEEDBACK_PUSH_SETTINGS_HREF}
              className="flex items-center gap-2 rounded-md px-1 py-1.5 -mx-1 text-xs text-muted-foreground hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{notifySummary}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </Link>
          )}

          {mineLoading && <ZeilenSkeleton label={tc('laedt')} />}
          {mineError && <p className="text-sm text-destructive">{mineError}</p>}
          {!mineLoading && !mineError && mine.length === 0 && (
            <p className="text-sm text-muted-foreground">{t('mine.empty')}</p>
          )}
          <ul className="space-y-1">
            {mine.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => void openDetail(item.id)}
                  className="w-full text-left flex items-start gap-2 rounded-md border border-transparent px-1 py-2.5 -mx-1 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {t('mine.issueNumber', { number: item.issueNumber })}
                      </span>
                      <FeedbackStatusBadge status={item.status} label={item.statusLabel} />
                      <FeedbackTypeLabel type={item.type} />
                    </div>
                    <p className="text-sm font-medium text-foreground">{item.title}</p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 mt-1" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <ResponsiveModal
        open={detailOpen}
        onOpenChange={handleDetailOpenChange}
        title={detail?.title ?? t('detail.fallbackTitle')}
        description={
          detail
            ? t('detail.meta', {
                number: detail.issueNumber,
                date: formatCreatedAt(detail.createdAt),
              })
            : undefined
        }
      >
        <div className="space-y-4 p-1">
          {detailLoading && <p className="text-sm text-muted-foreground">{tc('pageLoading')}</p>}
          {detailError && <p className="text-sm text-destructive">{detailError}</p>}
          {detail && !detailLoading && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <FeedbackStatusBadge status={detail.status} label={detail.statusLabel} />
                <FeedbackTypeLabel type={detail.type} />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  {t('detail.yourText')}
                </p>
                <div className="rounded-md border border-border/60 bg-muted/30 px-3 py-2.5">
                  <p className="text-sm whitespace-pre-wrap break-words text-foreground">
                    {detail.description?.trim()
                      ? detail.description
                      : t('detail.noText')}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </ResponsiveModal>

      <ResponsiveModal
        open={notifyPromptOpen}
        onOpenChange={(open) => {
          if (!open) dismissNotifyPrompt()
          else setNotifyPromptOpen(true)
        }}
        title={t('prompt.title')}
        description={t('prompt.description')}
      >
        <div className="space-y-4 p-1">
          <FeedbackNotifyModeRadios
            idPrefix="feedback-prompt-mode"
            value={promptMode}
            onChange={setPromptMode}
            disabled={promptSaving}
            bordered
          />
          {promptError && <p className="text-sm text-destructive">{promptError}</p>}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              disabled={promptSaving}
              onClick={dismissNotifyPrompt}
            >
              {tc('notNow')}
            </Button>
            <Button
              type="button"
              disabled={promptSaving || !pushSettings}
              onClick={() => void enableNotifyFromPrompt()}
            >
              {promptSaving ? t('prompt.enabling') : t('prompt.enable')}
            </Button>
          </div>
        </div>
      </ResponsiveModal>
    </div>
  )
}
