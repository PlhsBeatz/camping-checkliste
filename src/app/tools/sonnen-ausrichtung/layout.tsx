import type { ReactNode } from 'react'
import { ModulGate } from '@/components/modul-gate'

/** Modul „sonnen_ausrichtung“ (#255): Hinweis statt Seite, wenn es im Team aus ist */
export default function Layout({ children }: { children: ReactNode }) {
  return <ModulGate modul="sonnen_ausrichtung">{children}</ModulGate>
}
