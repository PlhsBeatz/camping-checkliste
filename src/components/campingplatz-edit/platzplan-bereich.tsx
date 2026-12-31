'use client'

import { useState } from 'react'
import { ExternalLink, Plus, Search } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Aufklappen } from '@/components/aufklappen'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { CampingplatzFormular } from '@/lib/campingplatz-formular'

export function PlatzplanBereich({
  form,
  onChange,
  sucht,
  onSuchen,
}: {
  form: CampingplatzFormular
  onChange: (felder: Partial<CampingplatzFormular>) => void
  sucht: boolean
  onSuchen: () => void
}) {
  const t = useTranslations('campingplaetze.edit')
  const tp = useTranslations('campingplaetze.platzplan')
  const [vorlageOffen, setVorlageOffen] = useState(false)
  const planUrl = /^https?:\/\//i.test(form.platzplan_url.trim()) ? form.platzplan_url.trim() : null
  const zeigeVorlage = vorlageOffen || form.platzplan_url_vorlage.trim() !== ''

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor="cp-platzplan-url">{t('platzplanLink')}</Label>
        <Input
          id="cp-platzplan-url"
          type="url"
          inputMode="url"
          value={form.platzplan_url}
          onChange={(e) => onChange({ platzplan_url: e.target.value })}
          placeholder="https://…/lageplan.pdf"
        />
      </div>
      {planUrl ? (
        <Button asChild variant="outline" className="h-11">
          <a href={planUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="mr-2 h-4 w-4" aria-hidden />
            {tp('open')}
          </a>
        </Button>
      ) : (
        form.webseite.trim() &&
        !form.platzplan_url.trim() && (
          <Button type="button" variant="outline" className="h-11" disabled={sucht} onClick={onSuchen}>
            <Search className="mr-2 h-4 w-4" aria-hidden />
            {sucht ? t('researchBusy') : t('researchPlatzplan')}
          </Button>
        )
      )}
      <div className="space-y-1.5">
        <Label htmlFor="cp-platzplan-hinweis">{t('platzplanHinweis')}</Label>
        <Textarea
          id="cp-platzplan-hinweis"
          rows={2}
          value={form.platzplan_hinweis}
          onChange={(e) => onChange({ platzplan_hinweis: e.target.value })}
          placeholder={t('platzplanHinweisBeispiel')}
        />
      </div>
      <div className="border-t border-subtle pt-4">
        {!zeigeVorlage && (
          <>
            <p className="text-sm text-muted-foreground">{t('platzplanVorlageAngebot')}</p>
            <Button
              type="button"
              variant="ghost"
              className="-ml-2 h-11 px-2"
              onClick={() => setVorlageOffen(true)}
            >
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />
              {t('platzplanVorlageZeigen')}
            </Button>
          </>
        )}
        <Aufklappen offen={zeigeVorlage}>
          <div className="space-y-1.5">
            <Label htmlFor="cp-platzplan-vorlage">{t('platzplanVorlage')}</Label>
            <Input
              id="cp-platzplan-vorlage"
              value={form.platzplan_url_vorlage}
              onChange={(e) => {
                // Bleibt offen, auch wenn der Inhalt gerade gelöscht wird
                setVorlageOffen(true)
                onChange({ platzplan_url_vorlage: e.target.value })
              }}
              placeholder="https://…?platz={platznummer}"
              aria-describedby="cp-platzplan-vorlage-hinweis"
            />
            <p id="cp-platzplan-vorlage-hinweis" className="text-sm text-muted-foreground">
              {t.rich('platzplanVorlageHint', {
                placeholder: '{platznummer}',
                code: (chunks) => <code>{chunks}</code>,
              })}
            </p>
          </div>
        </Aufklappen>
      </div>
    </div>
  )
}
