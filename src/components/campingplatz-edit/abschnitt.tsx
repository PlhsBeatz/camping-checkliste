import type { ReactNode } from 'react'

/** Weiterer Abschnitt innerhalb eines Bereichs, mit Linie abgesetzt */
export function Abschnitt({ titel, children }: { titel: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t border-subtle pt-5">
      <h4 className="text-base font-semibold text-brand-heading">{titel}</h4>
      {children}
    </section>
  )
}
