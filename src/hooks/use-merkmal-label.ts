'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { isRastplatzMerkmal } from '@/lib/rastplatz-merkmale'

/** Anzeigename eines Rastplatz-Merkmals; unbekannte gespeicherte Werte erscheinen unverändert */
export function useMerkmalLabel(): (id: string) => string {
  const t = useTranslations('rastplaetze.merkmal')
  return useCallback((id: string) => (isRastplatzMerkmal(id) ? t(id) : id), [t])
}
