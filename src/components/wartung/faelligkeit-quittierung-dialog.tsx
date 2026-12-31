'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import type { Faelligkeit } from '@/lib/db/wartung'

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10)
}

export function FaelligkeitQuittierungDialog({
  open,
  onOpenChange,
  item,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: Faelligkeit | null
  onDone: (item: Faelligkeit, typ: 'quittiert' | 'erledigt') => void
}) {
  const t = useTranslations('wartung.quittierung')
  const tCommon = useTranslations('common')
  const [notiz, setNotiz] = useState('')
  const [datum, setDatum] = useState(todayYmd)
  const [bezugDatum, setBezugDatum] = useState('')
  const [gueltigBis, setGueltigBis] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isAlterAnzeige = item?.typ === 'alter_anzeige'

  useEffect(() => {
    if (!open || !item) return
    const today = todayYmd()
    setDatum(today)
    setNotiz('')
    setBezugDatum(isAlterAnzeige ? today : '')
    setGueltigBis('')
    setError(null)
  }, [open, item, isAlterAnzeige])

  const handleSubmit = async (typ: 'quittiert' | 'erledigt') => {
    if (!item) return

    if (isAlterAnzeige && typ === 'erledigt' && !bezugDatum && !gueltigBis) {
      setError(t('alterRequired'))
      return
    }

    setSaving(true)
    setError(null)
    try {
      const body: Record<string, unknown> = {
        ereignis_typ: typ,
        datum,
        notiz: notiz || null,
        updateLetzteErledigung: true,
      }

      if (isAlterAnzeige && typ === 'erledigt') {
        body.bezug_datum = bezugDatum || null
        body.gueltig_bis = gueltigBis || null
      }

      const res = await fetch(`/api/faelligkeiten/${item.id}/historie`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !data.success) {
        setError(apiFehlertext(data) ?? tCommon('saveFailed'))
        return
      }
      onDone(item, typ)
      onOpenChange(false)
    } catch {
      setError(tCommon('networkError'))
    } finally {
      setSaving(false)
    }
  }

  if (!item) return null

  return (
    <ResponsiveModal open={open} onOpenChange={onOpenChange} title={t('title', { name: item.name })}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {isAlterAnzeige ? t('introAlter') : t('intro')}
        </p>

        <div className="space-y-2">
          <Label>{t('datum')}</Label>
          <CalendarDatePicker value={datum} onChange={setDatum} dialogTitle={tCommon('pickDate')} />
        </div>

        {isAlterAnzeige && (
          <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">
              {t('alterHint')}
            </p>
            <div className="space-y-2">
              <Label>{t('bezugDatum')}</Label>
              <CalendarDatePicker
                value={bezugDatum}
                onChange={setBezugDatum}
                dialogTitle={t('bezugDatum')}
              />
            </div>
            <div className="space-y-2">
              <Label>{t('gueltigBis')}</Label>
              <CalendarDatePicker
                value={gueltigBis}
                onChange={setGueltigBis}
                dialogTitle={t('gueltigBis')}
              />
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label>{t('notiz')}</Label>
          <Textarea value={notiz} onChange={(e) => setNotiz(e.target.value)} rows={2} />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tCommon('cancel')}
          </Button>
          <Button
            variant="secondary"
            disabled={saving}
            onClick={() => void handleSubmit('quittiert')}
          >
            {t('quittiert')}
          </Button>
          <Button disabled={saving} onClick={() => void handleSubmit('erledigt')}>
            {t('erledigt')}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  )
}
