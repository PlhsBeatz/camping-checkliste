import { Suspense } from 'react'
import { EinrichtungsAssistent } from '@/components/einrichtung/einrichtungs-assistent'
import { Laden } from '@/components/einrichtung/rahmen'

/** Einrichtungsassistent für neue Teams – bewusst ohne App-Menü (docs/DESIGN.md, Ausnahmen) */
export default function EinrichtungPage() {
  return (
    <Suspense fallback={<Laden />}>
      <EinrichtungsAssistent />
    </Suspense>
  )
}
