'use client'

import { useCallback } from 'react'
import { EMPTY_VALUE_MAPS, type ValueMaps } from '@/lib/equipment-import'

/**
 * Gespeicherte Zuordnungsprofile des Ausrüstungsimports (#324), je Kopfzeilen-Signatur.
 * Gerätebezogen in localStorage – reicht für „beim nächsten Import wiederverwenden“.
 */
const KEY = 'campcheck.importProfiles.ausruestung'
const MAX_PROFILES = 10

export interface ImportProfile {
  targets: string[]
  maps: ValueMaps
  savedAt: string
}

function readAll(): Record<string, ImportProfile> {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Record<string, ImportProfile>) : {}
  } catch {
    return {}
  }
}

export function useImportProfiles() {
  const load = useCallback((signature: string): ImportProfile | null => {
    const p = readAll()[signature]
    if (!p) return null
    return { ...p, maps: { ...EMPTY_VALUE_MAPS, ...p.maps } }
  }, [])

  const save = useCallback((signature: string, targets: string[], maps: ValueMaps) => {
    const all = readAll()
    all[signature] = { targets, maps, savedAt: new Date().toISOString() }
    const trimmed = Object.entries(all)
      .sort((a, b) => b[1].savedAt.localeCompare(a[1].savedAt))
      .slice(0, MAX_PROFILES)
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(trimmed)))
    } catch {
      // ignore
    }
  }, [])

  return { load, save }
}
