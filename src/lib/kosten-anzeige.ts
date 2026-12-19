import { formatCurrency } from '@/lib/i18n/format'

/** Millionstel USD → Anzeige mit bis zu 4 Nachkommastellen (API-Nutzung, Kontingente) */
export function kostenMikroText(mikro: number): string {
  return formatCurrency(mikro / 1_000_000, 'USD', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
}
