'use client'

/**
 * Schwere Dialoge erst beim ersten Öffnen nachladen (#261).
 *
 * Solange `open` nie `true` war, wird weder das Modul geladen noch etwas gerendert. Nach dem
 * ersten Öffnen bleibt die Komponente gemountet, damit Schließ-Animationen und interner State
 * wie bisher funktionieren. Nur für Dialoge, die im geschlossenen Zustand nichts tun
 * (Effekte hängen an `open`).
 */
import dynamic from 'next/dynamic'
import { useState, type ComponentType } from 'react'
import type { VacationEditModalProps } from '@/components/vacation-edit-modal'
import type { BookingImportDialogProps } from '@/components/booking-import-dialog'

function lazyWhenOpened<P extends { open: boolean }>(
  loader: () => Promise<ComponentType<P>>
): ComponentType<P> {
  const Impl = dynamic(loader, { ssr: false, loading: () => null })
  function LazyDialog(props: P) {
    const [wasOpened, setWasOpened] = useState(props.open)
    if (props.open && !wasOpened) setWasOpened(true)
    return wasOpened ? <Impl {...props} /> : null
  }
  return LazyDialog
}

export const LazyVacationEditModal = lazyWhenOpened<VacationEditModalProps>(() =>
  import('@/components/vacation-edit-modal').then((m) => m.VacationEditModal)
)

export const LazyBookingImportDialog = lazyWhenOpened<BookingImportDialogProps>(() =>
  import('@/components/booking-import-dialog').then((m) => m.BookingImportDialog)
)
