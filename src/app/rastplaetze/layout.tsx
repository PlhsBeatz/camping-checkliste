import type { ReactNode } from 'react'
import { ModulGate } from '@/components/modul-gate'

/** Modul „rastplaetze“ (#255): Hinweis statt Seite, wenn es im Team aus ist */
export default function Layout({ children }: { children: ReactNode }) {
  return <ModulGate modul="rastplaetze">{children}</ModulGate>
}
