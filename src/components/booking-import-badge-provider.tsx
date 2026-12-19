'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { useAuth, useModulAktiv } from '@/components/auth-provider'
import { useBookingImportBadgeState } from '@/hooks/use-booking-import-badge'

const BookingImportBadgeContext = createContext(0)

export function BookingImportBadgeProvider({ children }: { children: ReactNode }) {
  // Zähler nur für Personen, die Importe sehen dürfen (#418) – sonst kein Aufruf der API
  const { canManageBookingImports, loading } = useAuth()
  // … und nur mit eingeschaltetem Modul Buchungsimport (#255)
  const modulAn = useModulAktiv('buchungsimport')
  const enabled = canManageBookingImports && modulAn && !loading
  const count = useBookingImportBadgeState(enabled)

  return (
    <BookingImportBadgeContext.Provider value={enabled ? count : 0}>
      {children}
    </BookingImportBadgeContext.Provider>
  )
}

export function useBookingImportBadge() {
  return useContext(BookingImportBadgeContext)
}
