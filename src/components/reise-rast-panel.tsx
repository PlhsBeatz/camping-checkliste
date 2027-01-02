'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ThumbsDown, ThumbsUp, ChevronDown, MapPin, X } from 'lucide-react'
import type { ApiResponse } from '@/lib/api-types'
import type { NearbyPlaceResult } from '@/app/api/places/nearby/route'
import type { Rastplatz, RastplatzBewertung } from '@/lib/db/types'
import { useMerkmalLabel } from '@/hooks/use-merkmal-label'
import { RASTPLATZ_MERKMALE } from '@/lib/rastplatz-merkmale'
import type { ManuelleRast } from '@/hooks/use-rast-vorschlag'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { meldeErfolg } from '@/lib/meldung'
import { cacheRastplatz } from '@/lib/offline-db'

interface ReiseRastPanelProps {
  status: ManuelleRast['status']
  /** Über „Ich mache gerade Rast“ geöffnet */
  manuell: boolean
  places: NearbyPlaceResult[]
  vacationId?: string | null
  onErneut: () => void
  onDismiss: () => void
  onSaved?: (r: Rastplatz) => void
}

export function ReiseRastPanel({
  status,
  manuell,
  places,
  vacationId,
  onErneut,
  onDismiss,
  onSaved,
}: ReiseRastPanelProps) {
  const t = useTranslations('rastplaetze.reisePanel')
  const merkmalLabel = useMerkmalLabel()
  const [selectedIdx, setSelectedIdx] = useState(0)
  const tc = useTranslations('common')
  const [saving, setSaving] = useState(false)
  const [merkmale, setMerkmale] = useState<string[]>([])
  const [showMerkmale, setShowMerkmale] = useState(false)
  const [showPicker, setShowPicker] = useState(false)

  const loading = status === 'ortung' || status === 'sucht'
  const fehler = status === 'ortungFehler' || status === 'suchFehler' || status === 'warten' ? status : null
  const selected = places[selectedIdx] ?? null

  const save = async (bewertung: RastplatzBewertung) => {
    if (!selected) return
    setSaving(true)
    try {
      const res = await fetch('/api/rastplaetze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: selected.name,
          bewertung,
          kategorie: selected.kategorie,
          merkmale,
          adresse: selected.address,
          ort: selected.ort,
          land: selected.land,
          bundesland: selected.bundesland,
          lat: selected.lat,
          lng: selected.lng,
          google_place_id: selected.placeId,
          entdeckt_urlaub_id: vacationId ?? null,
        }),
      })
      const data = (await res.json()) as ApiResponse<Rastplatz>
      if (!data.success || !data.data) {
        toast.error(apiFehlertext(data) ?? tc('saveFailed'))
        return
      }
      meldeErfolg(bewertung === 'empfehlung' ? t('empfehlungGespeichert') : t('noGoGespeichert'))
      try {
        await cacheRastplatz(data.data)
      } catch {
        /* ignore */
      }
      onSaved?.(data.data)
      onDismiss()
    } catch {
      // Funkloch: Panel bleibt offen, damit der Rastplatz nicht verloren geht
      toast.error(tc('saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      data-unten-belegt
      aria-label={t('title')}
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 z-50 max-w-md mx-auto"
    >
      <div className="bg-card border shadow-lg rounded-xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium">
              <MapPin className="h-4 w-4 text-primary shrink-0" />
              {t('title')}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {manuell ? t('manuell') : t('angehalten')}
            </p>
          </div>
          <Button aria-label={t('schliessen')} variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onDismiss}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {loading && <p className="text-sm text-muted-foreground">{status === 'ortung' ? t('ortung') : t('suche')}</p>}

        {!loading && selected && (
          <div>
            <button
              type="button"
              className="w-full text-left flex items-center justify-between gap-2"
              onClick={() => places.length > 1 && setShowPicker(!showPicker)}
            >
              <span className="font-medium truncate">{selected.name}</span>
              {places.length > 1 && <ChevronDown className="h-4 w-4 shrink-0" />}
            </button>
            <p className="text-xs text-muted-foreground truncate">{selected.address}</p>
            {showPicker && places.length > 1 && (
              <div className="mt-2 border rounded-md max-h-32 overflow-y-auto">
                {places.map((p, i) => (
                  <button
                    key={`${p.lat}-${p.lng}-${i}`}
                    type="button"
                    className={cn(
                      'w-full text-left px-2 py-1.5 text-sm hover:bg-muted',
                      i === selectedIdx && 'bg-muted font-medium'
                    )}
                    onClick={() => {
                      setSelectedIdx(i)
                      setShowPicker(false)
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {fehler && (
          <div className="space-y-2" role="alert">
            <p className="text-sm text-muted-foreground">{t(`fehler.${fehler}`)}</p>
            <Button variant="outline" size="sm" onClick={onErneut}>
              {t('erneut')}
            </Button>
          </div>
        )}

        {!loading && !fehler && !selected && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {t('keinOrt')}
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link href="/rastplaetze">{t('inRastplaetzenSuchen')}</Link>
            </Button>
          </div>
        )}

        <div className="flex gap-2">
          <Button
            className="flex-1 bg-green-700 hover:bg-green-800"
            disabled={saving || !selected}
            onClick={() => void save('empfehlung')}
          >
            <ThumbsUp className="h-4 w-4 mr-1" />
            {t('empfehlung')}
          </Button>
          <Button
            variant="destructive"
            className="flex-1"
            disabled={saving || !selected}
            onClick={() => void save('no_go')}
          >
            <ThumbsDown className="h-4 w-4 mr-1" />
            {t('noGo')}
          </Button>
        </div>

        <button
          type="button"
          className="text-xs text-muted-foreground underline"
          onClick={() => setShowMerkmale(!showMerkmale)}
        >
          {showMerkmale ? t('merkmaleAusblenden') : t('merkmaleOptional')}
        </button>

        {showMerkmale && (
          <div className="flex flex-wrap gap-1">
            {RASTPLATZ_MERKMALE.slice(0, 8).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() =>
                  setMerkmale((prev) =>
                    prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]
                  )
                }
                className={cn(
                  'text-xs px-2 py-0.5 rounded-full border',
                  merkmale.includes(m)
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted'
                )}
              >
                {merkmalLabel(m)}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
