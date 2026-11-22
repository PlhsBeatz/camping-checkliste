'use client'

/**
 * Wohnwagen-Katalog und Grundriss-Bild im Transportmittel-Dialog (#245):
 * lokaler Katalog-Lookup, Websuche (OpenRouter) mit Bildkandidaten, Bild übernehmen/anpassen.
 * Aus `transportmittel-manager.tsx` ausgelagert; Verhalten unverändert.
 */
import { useState } from 'react'
import {
  TransportVehicle,
} from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import type { Dispatch, SetStateAction } from 'react'
import type { FormState } from '@/components/transportmittel/form-state'

export function useWohnwagenKatalog({
  form,
  setForm,
  grundrissMode,
  editingVehicle,
  onRefresh,
}: {
  form: FormState
  setForm: Dispatch<SetStateAction<FormState>>
  grundrissMode: boolean
  editingVehicle: TransportVehicle | null
  onRefresh: () => void | Promise<void>
}) {
  const [katalogHint, setKatalogHint] = useState<string | null>(null)
  const [katalogLoading, setKatalogLoading] = useState(false)
  const [katalogNetLoading, setKatalogNetLoading] = useState(false)
  const [katalogImageUrl, setKatalogImageUrl] = useState<string | null>(null)
  const [katalogId, setKatalogId] = useState<string | null>(null)
  const [imageCandidates, setImageCandidates] = useState<
    Array<{ url: string; score: number; hint: string }>
  >([])
  const [existingPickUrl, setExistingPickUrl] = useState<string | null>(null)
  const [imagePickSelection, setImagePickSelection] = useState<string | null>(null)
  const [imageApplyLoading, setImageApplyLoading] = useState(false)

  const applyKatalogLookup = async () => {
    if (!grundrissMode) return
    const hersteller = form.hersteller.trim()
    const modell = form.modell.trim()
    if (!hersteller || !modell) {
      setKatalogHint('Bitte Hersteller und Modell eingeben.')
      return
    }
    setKatalogLoading(true)
    setKatalogHint(null)
    try {
      const params = new URLSearchParams({ hersteller, modell })
      if (form.baujahr.trim()) params.set('baujahr', form.baujahr.trim())
      const res = await fetch(`/api/transport-vehicles/katalog-lookup?${params}`)
      const data = (await res.json()) as ApiResponse<{
        id: string
        laenge_m: number
        breite_m: number
        hersteller: string
        modell: string
        imageUrl?: string | null
      } | null>
      if (!data.success || !data.data) {
        setKatalogHint(
          'Kein lokaler Katalog-Treffer – „Aus Netz aktualisieren“ oder Maße manuell.'
        )
        return
      }
      setForm((prev) => ({
        ...prev,
        laengeM: String(data.data!.laenge_m),
        breiteM: String(data.data!.breite_m),
      }))
      setKatalogId(data.data.id)
      clearImagePicker()
      setKatalogImageUrl(data.data.imageUrl ?? null)
      setKatalogHint(
        [
          `Aus lokalem Katalog: ${data.data.hersteller} ${data.data.modell} (${data.data.laenge_m}×${data.data.breite_m} m)`,
          data.data.imageUrl
            ? 'Bestehendes Bild geladen – bei Bedarf „Bild anpassen“.'
            : null,
        ]
          .filter(Boolean)
          .join('\n')
      )
    } catch {
      setKatalogHint('Katalog-Lookup fehlgeschlagen (offline?).')
    } finally {
      setKatalogLoading(false)
    }
  }

  const clearImagePicker = () => {
    setImageCandidates([])
    setExistingPickUrl(null)
    setImagePickSelection(null)
  }

  /** OpenRouter-Websuche → Maße + Bildkandidaten zur Auswahl */
  const refreshKatalogFromNet = async () => {
    if (!grundrissMode) return
    const hersteller = form.hersteller.trim()
    const modell = form.modell.trim()
    if (!hersteller || !modell) {
      setKatalogHint('Bitte Hersteller und Modell eingeben.')
      return
    }
    setKatalogNetLoading(true)
    setKatalogHint(null)
    clearImagePicker()
    try {
      const res = await fetch('/api/transport-vehicles/katalog-refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hersteller,
          modell,
          baujahr: form.baujahr.trim() ? Number(form.baujahr.trim()) : null,
          applyToTransportId: editingVehicle?.id ?? null,
        }),
      })
      const data = (await res.json()) as ApiResponse<{
        entry: {
          id: string
          hersteller: string
          modell: string
          laenge_m: number
          breite_m: number
          laenge_gesamt_m?: number | null
          laenge_aufbau_m?: number | null
          baujahr_von?: number | null
          source_url?: string | null
          mass_hinweis?: string | null
        }
        imageUrl: string | null
        imageWarning?: string | null
        sourceNotes?: string | null
        massKlarheit?: string | null
        imageCandidates?: Array<{ url: string; score: number; hint: string }>
        existingImageUrl?: string | null
        katalogId?: string
      }>
      if (!data.success || !data.data) {
        setKatalogHint(data.error ?? 'Netz-Aktualisierung fehlgeschlagen')
        return
      }
      const {
        entry,
        massKlarheit,
        imageCandidates: candidates = [],
        existingImageUrl,
        katalogId: kid,
      } = data.data
      const placeLen =
        entry.laenge_aufbau_m ?? entry.laenge_m ?? entry.laenge_gesamt_m ?? null
      setForm((prev) => ({
        ...prev,
        laengeM: placeLen != null ? String(placeLen) : prev.laengeM,
        breiteM: String(entry.breite_m),
        baujahr:
          prev.baujahr.trim() ||
          (entry.baujahr_von != null ? String(entry.baujahr_von) : prev.baujahr),
      }))
      setKatalogId(kid ?? entry.id)
      const existing = existingImageUrl
        ? `${existingImageUrl}${existingImageUrl.includes('?') ? '&' : '?'}t=${Date.now()}`
        : null
      setExistingPickUrl(existing)
      setImageCandidates(candidates)
      setKatalogImageUrl(existing)
      if (candidates[0]) {
        setImagePickSelection(`url:${candidates[0].url}`)
      } else if (existing) {
        setImagePickSelection('keep')
      } else {
        setImagePickSelection('skip')
      }
      setKatalogHint(
        [
          `Aus Netz: ${entry.hersteller} ${entry.modell}`,
          massKlarheit || entry.mass_hinweis,
        ]
          .filter(Boolean)
          .join('\n')
      )
      if (editingVehicle?.id) onRefresh()
    } catch {
      setKatalogHint('Netz-Aktualisierung fehlgeschlagen (offline / API?).')
    } finally {
      setKatalogNetLoading(false)
    }
  }

  const applySelectedGrundrissImage = async () => {
    if (!katalogId || !imagePickSelection) return
    setImageApplyLoading(true)
    setKatalogHint(null)
    try {
      let mode: 'url' | 'keep' | 'reprocess-existing' | 'skip' | 'clear' = 'skip'
      let imageUrl: string | null = null
      if (imagePickSelection === 'keep') mode = 'keep'
      else if (imagePickSelection === 'reprocess') mode = 'reprocess-existing'
      else if (imagePickSelection === 'skip') mode = 'skip'
      else if (imagePickSelection === 'clear') mode = 'clear'
      else if (imagePickSelection.startsWith('url:')) {
        mode = 'url'
        imageUrl = imagePickSelection.slice(4)
      }

      const res = await fetch('/api/transport-vehicles/katalog-apply-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          katalogId,
          applyToTransportId: editingVehicle?.id ?? null,
          mode,
          imageUrl,
        }),
      })
      const data = (await res.json()) as ApiResponse<{
        imageUrl: string | null
        warning?: string | null
        kept?: boolean
        skipped?: boolean
        cleared?: boolean
      }>
      if (!data.success || !data.data) {
        setKatalogHint(data.error ?? 'Bildübernahme fehlgeschlagen')
        return
      }
      if (data.data.skipped) {
        clearImagePicker()
        setKatalogHint('Auswahl geschlossen – gespeichertes Bild unverändert.')
        return
      }
      if (data.data.cleared) {
        clearImagePicker()
        setKatalogImageUrl(null)
        setExistingPickUrl(null)
        setKatalogHint('Grundriss-Bild gelöscht.')
        if (editingVehicle?.id) onRefresh()
        return
      }
      const nextUrl = data.data.imageUrl
        ? `${data.data.imageUrl}${data.data.imageUrl.includes('?') ? '&' : '?'}v=${Date.now()}`
        : null
      setKatalogImageUrl(nextUrl)
      clearImagePicker()
      setExistingPickUrl(null)
      setKatalogHint(
        [
          data.data.kept
            ? 'Bestehendes Grundriss-Bild behalten.'
            : 'Grundriss-Bild übernommen und am Fahrzeug überschrieben.',
          data.data.warning,
        ]
          .filter(Boolean)
          .join('\n')
      )
      if (editingVehicle?.id) onRefresh()
    } catch {
      setKatalogHint('Bildübernahme fehlgeschlagen.')
    } finally {
      setImageApplyLoading(false)
    }
  }

  /** Bestehendes Bild ohne Netzsuche anpassen (zuschneiden / behalten). */
  const openExistingImageAdjust = async () => {
    if (!katalogImageUrl) return
    let kid = katalogId
    if (!kid) {
      const hersteller = form.hersteller.trim()
      const modell = form.modell.trim()
      if (hersteller && modell) {
        try {
          const params = new URLSearchParams({ hersteller, modell })
          if (form.baujahr.trim()) params.set('baujahr', form.baujahr.trim())
          const res = await fetch(`/api/transport-vehicles/katalog-lookup?${params}`)
          const data = (await res.json()) as ApiResponse<{ id: string } | null>
          if (data.success && data.data?.id) {
            kid = data.data.id
            setKatalogId(kid)
          }
        } catch {
          /* ignore */
        }
      }
    }
    setExistingPickUrl(katalogImageUrl)
    setImageCandidates([])
    setImagePickSelection('keep')
    if (!kid) {
      setKatalogHint(
        'Kein Katalogeintrag gefunden. Bitte zuerst „Aus Katalog vorschlagen“ oder „Aus Netz aktualisieren“.'
      )
    } else {
      setKatalogHint('Bestehendes Bild: behalten oder neu zuschneiden.')
    }
  }

  return {
    katalogHint,
    setKatalogHint,
    katalogLoading,
    katalogNetLoading,
    katalogImageUrl,
    setKatalogImageUrl,
    katalogId,
    setKatalogId,
    imageCandidates,
    setImageCandidates,
    existingPickUrl,
    setExistingPickUrl,
    imagePickSelection,
    setImagePickSelection,
    imageApplyLoading,
    applyKatalogLookup,
    clearImagePicker,
    refreshKatalogFromNet,
    applySelectedGrundrissImage,
    openExistingImageAdjust,
  }
}
