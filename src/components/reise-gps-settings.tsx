'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ZeilenSkeleton } from '@/components/list-skeleton'
import { MapPin } from 'lucide-react'
import type { ApiResponse } from '@/lib/api-types'
import {
  REISE_GPS_MODES,
  DEFAULT_REISE_GPS_MODE,
  type ReiseGpsMode,
} from '@/lib/reise-gps-settings'

export function ReiseGpsSettings() {
  const t = useTranslations('standort.reiseGps')
  const tc = useTranslations('common')
  const [mode, setMode] = useState<ReiseGpsMode>(DEFAULT_REISE_GPS_MODE)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const loadSettings = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/profile/reise-gps', { credentials: 'include' })
      const json = (await res.json()) as ApiResponse<{ mode: ReiseGpsMode }>
      if (json.success && json.data?.mode) {
        setMode(json.data.mode)
      } else {
        setError(apiFehlertext(json) ?? t('loadFailed'))
      }
    } catch {
      setError(t('loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const handleChange = async (next: ReiseGpsMode) => {
    const prev = mode
    setMode(next)
    setSaving(true)
    setError(null)
    setSuccess(false)
    try {
      const res = await fetch('/api/profile/reise-gps', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode: next }),
      })
      const json = (await res.json()) as ApiResponse<{ mode: ReiseGpsMode }>
      if (!json.success) {
        setMode(prev)
        setError(apiFehlertext(json) ?? tc('saveFailed'))
        return
      }
      setSuccess(true)
      window.dispatchEvent(
        new CustomEvent('reise-gps-settings-changed', { detail: { mode: next } })
      )
    } catch {
      setMode(prev)
      setError(tc('saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5" />
            {t('title')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ZeilenSkeleton label={tc('laedt')} />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="h-5 w-5" />
          {t('title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t('intro')}
        </p>

        <RadioGroup
          value={mode}
          onValueChange={(v) => void handleChange(v as ReiseGpsMode)}
          disabled={saving}
          className="space-y-3"
        >
          {REISE_GPS_MODES.map((value) => (
            <div
              key={value}
              className="flex items-start gap-3 rounded-lg border border-border/60 p-3"
            >
              <RadioGroupItem value={value} id={`reise-gps-${value}`} className="mt-0.5" />
              <div className="space-y-0.5">
                <Label htmlFor={`reise-gps-${value}`} className="text-sm font-medium cursor-pointer">
                  {t(`mode.${value}.label`)}
                </Label>
                <p className="text-xs text-muted-foreground">{t(`mode.${value}.description`)}</p>
              </div>
            </div>
          ))}
        </RadioGroup>

        {error && <p className="text-sm text-destructive">{error}</p>}
        {success && !error && (
          <p className="text-sm text-emerald-700 dark:text-emerald-400">{t('saved')}</p>
        )}
      </CardContent>
    </Card>
  )
}
