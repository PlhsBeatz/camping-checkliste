'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { ApiResponse } from '@/lib/api-types'
import type { CategorySuggestMatch } from '@/lib/category-suggest-types'
import {
  applyGepacktFuerVorschlag,
  gepacktFuerGeaendert,
  type EquipmentFormValues,
  type MitreisendenZeile,
} from '@/lib/equipment-form'

export function useCategorySuggestion(name: string, enabled: boolean, opts?: { gepacktFuer?: boolean }) {
  const gepacktFuer = opts?.gepacktFuer === true
  const [suggestion, setSuggestion] = useState<CategorySuggestMatch | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const trimmed = name.trim()
    if (!enabled || trimmed.length < 3) {
      setSuggestion(null)
      return
    }

    // Antworten zu einem inzwischen geänderten Namen verwerfen
    let veraltet = false
    const handle = window.setTimeout(() => {
      setLoading(true)
      void fetch('/api/suggestions/category', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, ...(gepacktFuer ? { gepackt_fuer: true } : {}) }),
      })
        .then((r) => r.json() as Promise<ApiResponse<CategorySuggestMatch | null>>)
        .then((json: ApiResponse<CategorySuggestMatch | null>) => {
          if (!veraltet) setSuggestion(json.success ? (json.data ?? null) : null)
        })
        .catch(() => {
          if (!veraltet) setSuggestion(null)
        })
        .finally(() => {
          if (!veraltet) setLoading(false)
        })
    }, 650)

    return () => {
      veraltet = true
      window.clearTimeout(handle)
      setLoading(false)
    }
  }, [name, enabled, gepacktFuer])

  return { suggestion, loading }
}

/**
 * „Gepackt für“ laut Vorschlag vorbelegen (#473), bis der Benutzer es selbst ändert.
 * Liefert den `onChange` fürs Formular; er merkt sich die eigene Auswahl.
 */
export function useGepacktFuerVorschlag(opts: {
  active: boolean
  suggestion: CategorySuggestMatch | null
  setForm: Dispatch<SetStateAction<EquipmentFormValues>>
  mitreisende: MitreisendenZeile[]
  /** „Weitere Mitreisende“ aufklappen, wenn der Vorschlag jemanden daraus enthält */
  onWeitereZeigen: (open: boolean) => void
}): (next: EquipmentFormValues) => void {
  const { active, suggestion, setForm, mitreisende, onWeitereZeigen } = opts
  const selbstGewaehlt = useRef(false)

  useEffect(() => {
    if (!active) {
      selbstGewaehlt.current = false
      return
    }
    if (selbstGewaehlt.current) return
    const vorschlag = suggestion?.gepackt_fuer
    setForm((prev) => applyGepacktFuerVorschlag(prev, vorschlag))
    if (mitreisende.some((m) => !m.urlaub_standard_mitnehmen && vorschlag?.standard_mitreisende.includes(m.id))) {
      onWeitereZeigen(true)
    }
  }, [active, suggestion, setForm, mitreisende, onWeitereZeigen])

  return useCallback(
    (next: EquipmentFormValues) =>
      setForm((prev) => {
        if (gepacktFuerGeaendert(prev, next)) selbstGewaehlt.current = true
        return next
      }),
    [setForm]
  )
}
