'use client'

import { useTranslations } from 'next-intl'
import {
  CampingplatzAddressAutocomplete,
  type CampingplatzAddressResolve,
} from '@/components/campingplatz-address-autocomplete'
import {
  RASTPLATZ_AUTOCOMPLETE_EXPANDED_TYPES,
  RASTPLATZ_AUTOCOMPLETE_PRIMARY_TYPES,
} from '@/lib/rastplatz-place-types'

export type RastplatzAddressResolve = CampingplatzAddressResolve

interface RastplatzAddressAutocompleteProps {
  value: string
  onChange: (value: string) => void
  onResolve: (result: RastplatzAddressResolve) => void
  placeholder?: string
}

/**
 * Autocomplete für Rastplätze: Tankstelle, Rastplatz, Autohof, Parkplatz;
 * Ausweitung auf Restaurants/Cafés; Google-Maps-Link als Fallback.
 */
export function RastplatzAddressAutocomplete({
  value,
  onChange,
  onResolve,
  placeholder,
}: RastplatzAddressAutocompleteProps) {
  const t = useTranslations('rastplaetze.suche')
  return (
    <CampingplatzAddressAutocomplete
      value={value}
      onChange={onChange}
      placeholder={placeholder ?? t('placeholder')}
      onResolve={onResolve}
      includedPrimaryTypes={[...RASTPLATZ_AUTOCOMPLETE_PRIMARY_TYPES]}
      expandedPrimaryTypes={[...RASTPLATZ_AUTOCOMPLETE_EXPANDED_TYPES]}
      expandTypesSearchLabel={t('weitereTypen')}
      noResultsExpandLabel={t('keinTrefferAusweiten')}
      enableGoogleLinkImport
      googleLinkImportLabel={t('linkImport')}
      expandedSearchHint={t('ausgeweitet')}
    />
  )
}
