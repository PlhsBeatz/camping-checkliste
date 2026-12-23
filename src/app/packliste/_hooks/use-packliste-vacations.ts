'use client'

/** Urlaubsliste für die Packliste (#245/#246) – gemeinsame Query mit IndexedDB-Fallback. */
import { useVacationsQuery } from '@/hooks/use-stammdaten-queries'

export function usePacklisteVacations() {
  const { data: vacations, isLoading } = useVacationsQuery()
  return { vacations, isLoading }
}
