'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { CountryFlag } from '@/components/country-flag'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { compareText, formatLand } from '@/lib/i18n/format'
import { LAENDER_CODES } from '@/lib/laender'

/**
 * Länderauswahl (#415): speichert den ISO-Code, zeigt Flagge und Namen in der Sprache der Seite.
 * Ein Wert außerhalb der Liste (Altdaten, seltenes Land aus Google) bleibt als eigener Eintrag wählbar.
 */
export function LandSelect({
  id,
  value,
  onChange,
  className,
}: {
  id?: string
  value: string
  onChange: (code: string) => void
  className?: string
}) {
  const t = useTranslations('laender')
  const optionen = useMemo(() => {
    const codes = value && !LAENDER_CODES.includes(value) ? [...LAENDER_CODES, value] : [...LAENDER_CODES]
    return codes
      .map((code) => ({ code, name: formatLand(code) }))
      .sort((a, b) => compareText(a.name, b.name))
  }, [value])

  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger id={id} className={className}>
        <SelectValue placeholder={t('auswaehlen')} />
      </SelectTrigger>
      <SelectContent>
        {optionen.map(({ code, name }) => (
          <SelectItem key={code} value={code}>
            <span className="inline-flex items-center gap-2">
              <CountryFlag land={code} width={20} />
              {name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
