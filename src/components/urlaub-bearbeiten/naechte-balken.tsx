'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { TriangleAlert } from 'lucide-react'
import type { Etappen } from '@/lib/urlaub-etappen'
import { cn } from '@/lib/utils'

/**
 * Nächte je Station im Verhältnis zueinander; ein Tipp öffnet die Station. Jeder Abschnitt bleibt
 * antippbar breit – bei vielen Stationen lässt sich der Balken deshalb waagerecht scrollen.
 */
export function NaechteBalken({
  etappen,
  namen,
  gewaehlt,
  onStation,
}: {
  etappen: Etappen
  namen: ReadonlyMap<string, string>
  gewaehlt: string | null
  onStation: (key: string) => void
}) {
  const t = useTranslations('urlaube.form')
  const rollRef = useRef<HTMLDivElement>(null)
  const [rand, setRand] = useState({ links: false, rechts: false })

  const messe = useCallback(() => {
    const el = rollRef.current
    if (!el) return
    const links = el.scrollLeft > 2
    const rechts = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setRand((r) => (r.links === links && r.rechts === rechts ? r : { links, rechts }))
  }, [])

  useEffect(() => {
    const el = rollRef.current
    if (!el) return
    const beobachter = new ResizeObserver(messe)
    beobachter.observe(el)
    messe()
    return () => beobachter.disconnect()
  }, [messe, etappen])

  // Gewählte Station in Sicht holen, ohne die Seite selbst zu bewegen
  useEffect(() => {
    const el = rollRef.current
    const teil = gewaehlt ? el?.querySelector<HTMLElement>('[data-gewaehlt]') : null
    if (!el || !teil) return
    el.scrollTo({ left: teil.offsetLeft - (el.clientWidth - teil.offsetWidth) / 2 })
  }, [gewaehlt])

  if (etappen.abschnitte.length === 0) return null
  const einzige = etappen.abschnitte.length === 1
  // Platz für „19 Nächte“ hat nur ein großer Anteil, und nur solange nichts scrollt
  const mitText = (naechte: number) =>
    einzige || (naechte / Math.max(1, etappen.naechte) >= 0.48 && etappen.abschnitte.length <= 5)

  return (
    <div className="relative">
      <div
        ref={rollRef}
        role="group"
        aria-label={t('naechteBalken')}
        onScroll={messe}
        data-vaul-no-drag
        className="relative flex gap-0.5 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:thin]"
      >
        {etappen.abschnitte.map((a) =>
          a.typ === 'luecke' ? (
            <span
              key={`luecke-${a.vorKey}`}
              style={{ flexGrow: a.naechte }}
              title={t('luecke', { count: a.naechte })}
              className="flex h-11 min-w-8 basis-0 items-center justify-center rounded-md border-2 border-dashed border-accent-orange bg-brand-orange/10 text-accent-orange"
            >
              <TriangleAlert className="h-4 w-4" aria-hidden />
              <span className="sr-only">{t('luecke', { count: a.naechte })}</span>
            </span>
          ) : (
            <button
              key={a.key}
              type="button"
              onClick={() => onStation(a.key)}
              data-gewaehlt={gewaehlt === a.key ? '' : undefined}
              aria-current={gewaehlt === a.key ? 'true' : undefined}
              aria-label={t('balkenStation', {
                nr: a.nr,
                name: namen.get(a.key) ?? '',
                naechte: t('naechte', { count: a.naechte }),
              })}
              style={{ flexGrow: Math.max(1, a.naechte) }}
              className={cn(
                'flex h-11 min-w-11 basis-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                gewaehlt === a.key
                  ? 'bg-primary text-white'
                  : 'bg-[hsl(var(--brand-green-soft)/0.5)] hover:bg-[hsl(var(--brand-green-soft)/0.8)]'
              )}
            >
              {!einzige && (
                <span
                  className={cn(
                    'flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums',
                    mitText(a.naechte) && 'bg-card text-foreground'
                  )}
                >
                  {a.nr}
                </span>
              )}
              {mitText(a.naechte) && t('naechte', { count: a.naechte })}
            </button>
          )
        )}
      </div>
      {/* Weicher Rand zeigt, dass es weitergeht */}
      {rand.links && (
        <span className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-card to-transparent" aria-hidden />
      )}
      {rand.rechts && (
        <span className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-card to-transparent" aria-hidden />
      )}
    </div>
  )
}
