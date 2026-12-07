'use client'

import { useTranslations } from 'next-intl'
import { isSeasonBucket } from '@/lib/packing-season-tags'
import type { SmartSuggestion } from '@/lib/smart-suggestions'
import { packingTargetVacation, xorHasBundle } from '@/lib/smart-suggestion-copy'

const KINDS = [
  'packing_add',
  'packing_copack',
  'temp_promote',
  'xor_candidate',
  'platzplan',
  'place_gap',
  'place_update',
] as const
type KnownKind = (typeof KINDS)[number]

function isKnownKind(kind: string): kind is KnownKind {
  return (KINDS as readonly string[]).includes(kind)
}

/** Übersetzte Texte einer Vorschlagskarte (Art, Button, Folgen, Ziel-Urlaub, Saison). */
export function useSmartSuggestionCopy() {
  const t = useTranslations('vorschlaege.card')

  const kindLabel = (s: SmartSuggestion): string =>
    isKnownKind(s.kind) ? t(`kind.${s.kind}`) : s.kind

  const targetVacation = (s: SmartSuggestion): string | null => {
    const v = packingTargetVacation(s)
    if (v === null) return null
    return v === 'current' ? t('currentVacation') : v.titel
  }

  const acceptLabel = (s: SmartSuggestion): string => {
    switch (s.kind) {
      case 'packing_add':
      case 'packing_copack':
        return t('accept.packing')
      case 'temp_promote':
        return t('accept.temp_promote')
      case 'platzplan':
        return t('accept.platzplan')
      case 'place_update':
        return t('accept.place_update')
      case 'xor_candidate':
        return t('accept.xor_candidate')
      default:
        return t('accept.default')
    }
  }

  const consequence = (s: SmartSuggestion): string => {
    if (s.kind === 'packing_add' || s.kind === 'packing_copack') {
      if (!packingTargetVacation(s)) {
        const was = String(s.payload.was ?? '').trim()
        return was
          ? t('consequence.packingNoVacation', { was })
          : t('consequence.packingNoVacationGeneric')
      }
      return t('consequence.packing')
    }
    if (s.kind === 'temp_promote') return t('consequence.temp_promote')
    if (s.kind === 'xor_candidate') {
      const names = Array.isArray(s.payload.names) ? s.payload.names.map(String) : []
      const pair =
        names.length >= 2 ? t('consequence.xorPair', { a: names[0] ?? '', b: names[1] ?? '' }) : t('consequence.xorPairFallback')
      return xorHasBundle(s)
        ? t('consequence.xorBundle', { pair })
        : t('consequence.xor', { pair })
    }
    if (s.kind === 'platzplan') return t('consequence.platzplan')
    if (s.kind === 'place_update') return t('consequence.place_update')
    return t('consequence.default')
  }

  const seasonHint = (s: SmartSuggestion): string | null => {
    const seasons = Array.isArray(s.payload.seasons) ? s.payload.seasons.map(String) : []
    const known = seasons.filter(isSeasonBucket)
    if (known.length === 0) return null
    return t('season', { seasons: known.map((b) => t(`seasonBucket.${b}`)).join('/') })
  }

  return { kindLabel, targetVacation, acceptLabel, consequence, seasonHint }
}
