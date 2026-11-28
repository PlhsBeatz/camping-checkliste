'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PrintPreset } from '@/lib/packliste-print'

/**
 * Druckoptionen mit Voreinstellungen (#325). Eigene Voreinstellungen und die zuletzt
 * genutzten Optionen liegen gerätebezogen in localStorage (wie Theme/Wetter-Hinweise).
 */
export function usePrintPresets<T extends object>(
  scope: string,
  defaults: T,
  builtins: PrintPreset<T>[]
) {
  const presetsKey = `campcheck.printPresets.${scope}`
  const lastKey = `campcheck.printOptions.${scope}`
  const [options, setOptionsState] = useState<T>(defaults)
  const [custom, setCustom] = useState<PrintPreset<T>[]>([])
  const [activePresetId, setActivePresetId] = useState<string | null>('standard')

  useEffect(() => {
    try {
      const rawPresets = localStorage.getItem(presetsKey)
      if (rawPresets) setCustom(JSON.parse(rawPresets) as PrintPreset<T>[])
      const rawLast = localStorage.getItem(lastKey)
      if (rawLast) {
        const last = JSON.parse(rawLast) as { options?: Partial<T>; presetId?: string | null }
        setOptionsState({ ...defaults, ...(last.options ?? {}) })
        setActivePresetId(last.presetId ?? null)
      }
    } catch {
      // ignore – Standard bleibt
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetsKey, lastKey])

  const persistLast = useCallback(
    (next: T, presetId: string | null) => {
      try {
        localStorage.setItem(lastKey, JSON.stringify({ options: next, presetId }))
      } catch {
        // ignore
      }
    },
    [lastKey]
  )

  const setOptions = useCallback(
    (patch: Partial<T>) => {
      setOptionsState((prev) => {
        const next = { ...prev, ...patch }
        persistLast(next, null)
        return next
      })
      setActivePresetId(null)
    },
    [persistLast]
  )

  const presets = useMemo(() => [...builtins, ...custom], [builtins, custom])

  const applyPreset = useCallback(
    (id: string) => {
      const preset = presets.find((p) => p.id === id)
      if (!preset) return
      const next = { ...defaults, ...preset.options }
      setOptionsState(next)
      setActivePresetId(id)
      persistLast(next, id)
    },
    [presets, defaults, persistLast]
  )

  const writeCustom = useCallback(
    (next: PrintPreset<T>[]) => {
      setCustom(next)
      try {
        localStorage.setItem(presetsKey, JSON.stringify(next))
      } catch {
        // ignore
      }
    },
    [presetsKey]
  )

  const savePreset = useCallback(
    (name: string) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const existing = custom.find((p) => p.name.toLowerCase() === trimmed.toLowerCase())
      const id = existing?.id ?? `eigen-${Date.now().toString(36)}`
      writeCustom([
        ...custom.filter((p) => p.id !== id),
        { id, name: trimmed, options: { ...options } },
      ])
      setActivePresetId(id)
      persistLast(options, id)
    },
    [custom, options, writeCustom, persistLast]
  )

  const deletePreset = useCallback(
    (id: string) => {
      writeCustom(custom.filter((p) => p.id !== id))
      if (activePresetId === id) setActivePresetId(null)
    },
    [custom, activePresetId, writeCustom]
  )

  return { options, setOptions, presets, activePresetId, applyPreset, savePreset, deletePreset }
}
