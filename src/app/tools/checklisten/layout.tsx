import type { ReactNode } from 'react'
import { ModulGate } from '@/components/modul-gate'

/** Modul „checklisten“ (#255): Hinweis statt Seite, wenn es im Team aus ist */
export default function Layout({ children }: { children: ReactNode }) {
  return <ModulGate modul="checklisten">{children}</ModulGate>
}
