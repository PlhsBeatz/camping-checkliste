'use client'

import { useEffect, useRef, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { CampingAppIcon } from '@/components/camping-app-icon'
import { SkeletonBereich } from '@/components/list-skeleton'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { LETZTER_PFLICHTSCHRITT } from '@/lib/einrichtung'
import { cn } from '@/lib/utils'
import { PALETTEN, StellplatzSzene, type SzeneStand } from './stellplatz-szene'

/** Rahmen: links bzw. oben die Szene, rechts bzw. darunter der Schritt */
export function Rahmen({
  szene,
  beenden,
  children,
}: {
  szene: SzeneStand
  /** Verlassen am Smartphone, oben rechts */
  beenden?: { text: string; onClick: () => void }
  children: ReactNode
}) {
  const farben = PALETTEN[szene.tageszeit]
  return (
    <main
      className="min-h-dvh bg-background lg:pl-[47%]"
      style={{ '--szene-text': farben.txt, '--szene-himmel': farben.h1 } as CSSProperties}
    >
      <div className="relative h-[216px] overflow-hidden bg-[var(--szene-himmel)] sm:h-[380px] lg:fixed lg:inset-y-0 lg:left-0 lg:h-auto lg:w-[47%]">
        <StellplatzSzene stand={szene} className="absolute inset-x-0 bottom-0 h-[390px] w-full lg:h-full" />
        <div className="relative flex items-center justify-between px-4 py-3 text-[var(--szene-text)] lg:px-11 lg:py-9">
          <span className="flex items-center gap-3">
            <CampingAppIcon className="h-10 w-10 rounded-lg" />
            {/* Markenname – wird nicht übersetzt */}
            <span className="text-xl font-bold tracking-tight">{'CampCheck'}</span>
          </span>
          {beenden && (
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-full px-4 text-foreground lg:hidden"
              onClick={beenden.onClick}
            >
              {beenden.text}
            </Button>
          )}
        </div>
      </div>
      <div className="relative -mt-6 rounded-t-3xl bg-background lg:mt-0 lg:rounded-none">{children}</div>
    </main>
  )
}

export function Laden() {
  const t = useTranslations('einrichtung')
  return (
    <Rahmen szene={{ tageszeit: 'morgen', reiseart: null, personen: 0, auto: false, lager: false }}>
      <SkeletonBereich label={t('laedt')} className="mx-auto max-w-[620px] space-y-4 px-4 py-6 lg:py-24">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </SkeletonBereich>
    </Rahmen>
  )
}

/** Große Knöpfe am Fuß eines Schritts */
export const KNOPF = 'h-[52px] rounded-xl text-base font-semibold'
export const KNOPF_LEISE = cn(KNOPF, 'text-brand-heading hover:bg-muted hover:text-foreground')

/** Ein Schritt im Rahmen: Fortschritt, Frage, Eingaben, Meldung und Knöpfe */
export function Schritt({
  schluessel,
  fokusBeimStart = false,
  marke,
  pflicht,
  extras = 0,
  extrasGesamt = 0,
  beenden,
  frage,
  einleitung,
  meldung,
  fuss,
  onSubmit,
  children,
}: {
  /** Wechselt er, springt die Seite nach oben und der Fokus auf die Frage (Screenreader liest sie vor) */
  schluessel: string | number
  fokusBeimStart?: boolean
  marke: string
  /** Erreichte Pflichtschritte und Extras für den Fortschrittsbalken */
  pflicht: number
  extras?: number
  extrasGesamt?: number
  beenden?: { text: string; onClick: () => void }
  frage: string
  einleitung: string
  meldung?: string | null
  fuss: ReactNode
  onSubmit: (e: FormEvent) => void
  children: ReactNode
}) {
  const ueberschrift = useRef<HTMLHeadingElement>(null)
  const ohneFokus = useRef(!fokusBeimStart)
  useEffect(() => {
    if (ohneFokus.current) {
      ohneFokus.current = false
      return
    }
    window.scrollTo({ top: 0, behavior: 'instant' })
    ueberschrift.current?.focus({ preventScroll: true })
  }, [schluessel])

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex min-h-[calc(100dvh-192px)] flex-col px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:min-h-0 lg:min-h-dvh lg:px-14 lg:pb-8 lg:pt-7"
    >
      <div className="flex min-h-11 items-center gap-4">
        <span className="shrink-0 text-sm font-semibold">{marke}</span>
        <span aria-hidden className="flex flex-1 gap-1">
          {Array.from({ length: LETZTER_PFLICHTSCHRITT }, (_, i) => (
            <span
              key={i}
              className={cn(
                'h-1.5 flex-1 rounded-full',
                pflicht > i ? 'bg-primary dark:bg-[hsl(var(--brand-green-heading))]' : 'bg-border'
              )}
            />
          ))}
          {Array.from({ length: extrasGesamt }, (_, i) => (
            <span
              key={`extra-${i}`}
              className={cn(
                'h-1.5 flex-1 rounded-full',
                extras > i ? 'bg-[hsl(var(--accent-orange-text))]' : 'bg-border'
              )}
            />
          ))}
        </span>
        {beenden && (
          <Button
            type="button"
            variant="link"
            className="hidden h-11 px-0 text-brand-heading lg:inline-flex"
            onClick={beenden.onClick}
          >
            {beenden.text}
          </Button>
        )}
      </div>

      {/* Ab lg steht die Überschrift links im Himmel der Szene */}
      <div className="space-y-1.5 pb-5 pt-2 lg:fixed lg:left-0 lg:top-28 lg:w-[47%] lg:space-y-3 lg:px-11 lg:text-[var(--szene-text)]">
        <h1
          ref={ueberschrift}
          tabIndex={-1}
          className="text-balance text-3xl font-bold tracking-tight text-brand-heading outline-none lg:text-[2.75rem] lg:leading-[1.08] lg:text-[var(--szene-text)]"
        >
          {frage}
        </h1>
        <p className="max-w-[430px] text-pretty text-muted-foreground lg:text-lg lg:text-[var(--szene-text)]">
          {einleitung}
        </p>
      </div>

      <div className="mx-auto flex w-full max-w-[620px] flex-1 flex-col lg:justify-center lg:py-5">{children}</div>

      <div className="mx-auto w-full max-w-[620px] pt-5">
        {meldung && (
          <p role="alert" className="mb-3 rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive-text">
            {meldung}
          </p>
        )}
        {fuss}
      </div>
    </form>
  )
}
