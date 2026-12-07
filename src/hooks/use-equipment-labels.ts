'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { EQUIPMENT_STATUS_VALUES, type EquipmentStatus } from '@/lib/equipment-import'
import type { MengenRegel } from '@/lib/packing-quantity'

/** Übersetzungsschlüssel (`equipment.status.*`) je gespeichertem Status-Wert. */
const STATUS_KEYS = {
  Normal: 'normal',
  'Immer gepackt': 'immerGepackt',
  'Fest Installiert': 'festInstalliert',
  Ausgemustert: 'ausgemustert',
} as const satisfies Record<EquipmentStatus, string>

function isEquipmentStatus(value: string): value is EquipmentStatus {
  return (EQUIPMENT_STATUS_VALUES as readonly string[]).includes(value)
}

/**
 * Anzeigename eines Ausrüstungs-Status. Gespeichert wird weiter der deutsche Wert
 * (`'Immer gepackt'` …); unbekannte Werte erscheinen unverändert.
 */
export function useEquipmentStatusLabel() {
  const t = useTranslations('equipment.status')
  return useCallback(
    (status: string | null | undefined) => {
      const value = String(status ?? '').trim()
      return isEquipmentStatus(value) ? t(STATUS_KEYS[value]) : value
    },
    [t]
  )
}

/** Kurzbeschreibung einer Mengenregel für Tooltips und Hinweise („Pro Tag 1 +2 Reserve“). */
export function useRegelKurzLabel() {
  const t = useTranslations('equipment.regel')
  return useCallback(
    (regel: MengenRegel | null | undefined) => {
      if (!regel) return ''
      const extra = (r: { reserve?: number; max?: number }) => ({
        reserve: r.reserve ? String(r.reserve) : 'none',
        max: r.max !== undefined ? String(r.max) : 'none',
      })
      switch (regel.typ) {
        case 'fest':
          return t('fest', { anzahl: regel.anzahl })
        case 'pro_tag':
          return t('proTag', { proTag: regel.proTag, ...extra(regel) })
        case 'pro_n_tage':
          return t('proNTage', { n: regel.n, ...extra(regel) })
        case 'pro_woche':
          return t('proWoche', { proWoche: regel.proWoche, ...extra(regel) })
        case 'schwellwert':
          return t('schwellwert', { count: regel.stufen.length })
        default:
          return ''
      }
    },
    [t]
  )
}
